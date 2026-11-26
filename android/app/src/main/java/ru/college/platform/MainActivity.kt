package ru.college.platform

import android.Manifest
import android.annotation.SuppressLint
import android.app.DownloadManager
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.net.ConnectivityManager
import android.net.Network
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.OpenableColumns
import android.view.View
import android.view.ViewGroup
import android.webkit.*
import android.widget.ImageButton
import android.widget.ProgressBar
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat

/**
 * Нативная оболочка College Platform: один WebView, портал и модули на одном HTTPS-origin.
 * Бизнес-логики здесь нет (ТЗ 6.2): только навигация, разрешения, сеть и ошибки.
 */
class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private lateinit var progress: ProgressBar
    private lateinit var btnHome: ImageButton
    private val ui = Handler(Looper.getMainLooper())
    private val prefs by lazy { getSharedPreferences("hub_prefs", Context.MODE_PRIVATE) }
    private var portal: Uri
        get() = Uri.parse(prefs.getString("custom_portal_url", BuildConfig.PORTAL_URL)!!)
        set(value) = prefs.edit().putString("custom_portal_url", value.toString()).apply()


    private var showingError = false
    private var lastBackAt = 0L
    private var fileCallback: ValueCallback<Array<Uri>>? = null
    private var pendingWebPermission: PermissionRequest? = null
    private var pendingGeo: Pair<String, GeolocationPermissions.Callback>? = null
    private var netCallback: ConnectivityManager.NetworkCallback? = null

    private val loadTimeout = Runnable { if (progress.progress < 100) showError("timeout") }

    // ---------- launchers ----------
    private val fileLauncher = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { res ->
        val cb = fileCallback ?: return@registerForActivityResult
        fileCallback = null
        val uris = WebChromeClient.FileChooserParams.parseResult(res.resultCode, res.data)
        if (uris != null && uris.any { sizeOf(it) > MAX_FILE_BYTES }) {
            Toast.makeText(this, R.string.file_too_big, Toast.LENGTH_LONG).show(); cb.onReceiveValue(null)
        } else cb.onReceiveValue(uris)
    }
    private val cameraPerm = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        val req = pendingWebPermission ?: return@registerForActivityResult
        pendingWebPermission = null
        if (granted && UrlPolicy.isTrustedOrigin(Uri.parse(req.origin.toString()))) req.grant(arrayOf(PermissionRequest.RESOURCE_VIDEO_CAPTURE))
        else { req.deny(); Toast.makeText(this, R.string.perm_denied, Toast.LENGTH_SHORT).show() }
    }
    private val geoPerm = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { res ->
        val (origin, cb) = pendingGeo ?: return@registerForActivityResult
        pendingGeo = null
        val ok = res.values.any { it }
        cb.invoke(origin, ok, false)
        if (!ok) Toast.makeText(this, R.string.perm_denied, Toast.LENGTH_SHORT).show()
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)
        webView = findViewById(R.id.webview)
        progress = findViewById(R.id.progress)
        btnHome = findViewById(R.id.btnHome)
                btnHome.setOnClickListener { showingError = false; webView.loadUrl(portal.buildUpon().fragment("/home").build().toString()) }
        btnHome.setOnLongClickListener { showChangeIpDialog(); true }
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
        with(webView.settings) {
            javaScriptEnabled = true                 // только доверенные origin (навигация ограничена allowlist)
            domStorageEnabled = true                 // сессия Supabase в localStorage
            allowFileAccess = false                  // asset-страницы остаются доступны
            allowContentAccess = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            setSupportMultipleWindows(false)
            mediaPlaybackRequiresUserGesture = true
            setGeolocationEnabled(true)              // решение принимает onGeolocationPermissionsShowPrompt
            textZoom = (resources.configuration.fontScale * 100).toInt().coerceIn(85, 200)
            userAgentString = userAgentString + " CollegePlatform/" + BuildConfig.VERSION_NAME
        }
        CookieManager.getInstance().apply { setAcceptCookie(true); setAcceptThirdPartyCookies(webView, false) }

        webView.webViewClient = HubClient()
        webView.webChromeClient = HubChrome()
        webView.setDownloadListener(::onDownload)

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() = onBack()
        })

        if (savedInstanceState != null) webView.restoreState(savedInstanceState) else loadPortal()
        registerNetworkWatcher()
    }

    // ---------- навигация ----------
    private fun loadPortal() {
        showingError = false
        if (!isOnline()) { showError("network"); return }
        webView.loadUrl(portal.toString())
    }

    private fun showError(reason: String) {
        ui.removeCallbacks(loadTimeout)
        showingError = true
        progress.visibility = View.GONE
        btnHome.visibility = View.GONE
        webView.stopLoading()
        webView.loadUrl("file:///android_asset/offline.html?reason=$reason")
        if (reason == "network" || reason == "timeout") showChangeIpDialog()
    }

    private fun showChangeIpDialog() {
        val input = android.widget.EditText(this).apply {
            hint = "Например: 10.22.63.45"
            setText(portal.host ?: "")
            setSingleLine()
        }
        AlertDialog.Builder(this)
            .setTitle("IP-адрес ноутбука")
            .setMessage("Введите IP из окна START_HUB.bat (порт 8443 подставится сам):")
            .setView(input)
            .setPositiveButton("Сохранить и обновить") { _, _ ->
                val newIp = input.text.toString().trim()
                if (newIp.isNotEmpty()) {
                    portal = Uri.parse("https://$newIp:8443/")
                    loadPortal()
                }
            }
            .setNegativeButton("Отмена", null)
            .show()
    }


    private fun onBack() {
        val onRoot = showingError || !webView.canGoBack()
        if (!onRoot) { webView.goBack(); return }
        val now = System.currentTimeMillis()
        if (now - lastBackAt < 2000) finish() else {
            lastBackAt = now; Toast.makeText(this, R.string.exit_hint, Toast.LENGTH_SHORT).show()
        }
    }

    private fun openExternally(uri: Uri) {
        try { startActivity(Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE)) }
        catch (e: ActivityNotFoundException) { Toast.makeText(this, R.string.no_browser, Toast.LENGTH_SHORT).show() }
    }

    private inner class HubClient : WebViewClient() {
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            val uri = request.url
            if (uri.scheme == "cp" && uri.host == "retry") { loadPortal(); return true }
            if (uri.toString().startsWith("file:///android_asset/offline.html")) return false
            if (UrlPolicy.isAllowedInWebView(uri)) return false
            if (UrlPolicy.isExternalHttps(uri)) openExternally(uri)      // внешние ссылки — системный браузер
            else Toast.makeText(this@MainActivity, R.string.blocked_url, Toast.LENGTH_LONG).show()
            return true
        }

        override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) {
            progress.visibility = View.VISIBLE; progress.progress = 5
            ui.removeCallbacks(loadTimeout); ui.postDelayed(loadTimeout, LOAD_TIMEOUT_MS)
        }

        override fun onPageFinished(view: WebView, url: String) {
            ui.removeCallbacks(loadTimeout); progress.visibility = View.GONE
            if (!url.startsWith("file:///android_asset/")) showingError = false
            btnHome.visibility = if (!showingError && UrlPolicy.isModulePath(Uri.parse(url))) View.VISIBLE else View.GONE
            CookieManager.getInstance().flush()
        }

        override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
            if (request.isForMainFrame && !request.url.toString().startsWith("file:///android_asset/")) showError("network")
        }

        override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, resp: WebResourceResponse) {
            if (request.isForMainFrame && resp.statusCode >= 400) showError("http")
        }

        // Ошибка сертификата: продолжать загрузку ЗАПРЕЩЕНО
        override fun onReceivedSslError(view: WebView, handler: SslErrorHandler, error: android.net.http.SslError) {
            handler.cancel(); showError("ssl")
        }

        // Падение/завершение процесса рендера: пересоздаём экран вместо аварийного закрытия
        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            (view.parent as? ViewGroup)?.removeView(view); view.destroy(); recreate(); return true
        }
    }

    private inner class HubChrome : WebChromeClient() {
        override fun onProgressChanged(view: WebView, newProgress: Int) { progress.progress = newProgress }

        override fun onShowFileChooser(view: WebView, cb: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
            if (!UrlPolicy.isTrustedOrigin(Uri.parse(view.url ?: ""))) { cb.onReceiveValue(null); return true }
            fileCallback?.onReceiveValue(null); fileCallback = cb
            return try { fileLauncher.launch(params.createIntent()); true }
            catch (e: ActivityNotFoundException) { fileCallback = null; cb.onReceiveValue(null); true }
        }

        // Камера: только доверенный origin + системное runtime-разрешение
        override fun onPermissionRequest(request: PermissionRequest) {
            val trusted = UrlPolicy.isTrustedOrigin(Uri.parse(request.origin.toString()))
            val wantsCamera = request.resources.contains(PermissionRequest.RESOURCE_VIDEO_CAPTURE)
            if (!trusted || !wantsCamera || request.resources.size != 1) { request.deny(); return }
            if (has(Manifest.permission.CAMERA)) request.grant(arrayOf(PermissionRequest.RESOURCE_VIDEO_CAPTURE))
            else { pendingWebPermission?.deny(); pendingWebPermission = request; cameraPerm.launch(Manifest.permission.CAMERA) }
        }

        // GPS: только модуль из allowlist, после явного подтверждения пользователя и системного разрешения
        override fun onGeolocationPermissionsShowPrompt(origin: String, callback: GeolocationPermissions.Callback) {
            val current = Uri.parse(webView.url ?: "")
            if (!UrlPolicy.geoAllowed(current)) { callback.invoke(origin, false, false); return }
            AlertDialog.Builder(this@MainActivity)
                .setTitle("Доступ к местоположению")
                .setMessage("Сервис «${UrlPolicy.moduleId(current)}» запрашивает ваше местоположение. Разрешить?")
                .setNegativeButton("Нет") { _, _ -> callback.invoke(origin, false, false) }
                .setPositiveButton("Разрешить") { _, _ ->
                    if (has(Manifest.permission.ACCESS_FINE_LOCATION) || has(Manifest.permission.ACCESS_COARSE_LOCATION)) callback.invoke(origin, true, false)
                    else { pendingGeo = origin to callback; geoPerm.launch(arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)) }
                }
                .setOnCancelListener { callback.invoke(origin, false, false) }.show()
        }
    }

    // ---------- скачивание ----------
    private fun onDownload(url: String, ua: String?, disp: String?, mime: String?, len: Long) {
        val uri = Uri.parse(url)
        if (!UrlPolicy.isTrustedOrigin(uri)) { Toast.makeText(this, R.string.blocked_url, Toast.LENGTH_LONG).show(); return }
        val name = URLUtil.guessFileName(url, disp, mime)
        val req = DownloadManager.Request(uri).setTitle(name).setMimeType(mime)
            .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
            .setDestinationInExternalFilesDir(this, android.os.Environment.DIRECTORY_DOWNLOADS, name)  // без WRITE_EXTERNAL_STORAGE
            .addRequestHeader("Cookie", CookieManager.getInstance().getCookie(url) ?: "")
            .addRequestHeader("User-Agent", ua ?: "")
        (getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager).enqueue(req)
        Toast.makeText(this, getString(R.string.download_started, name), Toast.LENGTH_SHORT).show()
    }

    // ---------- сеть ----------
    private fun isOnline(): Boolean {
        val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        return cm.activeNetworkInfo?.isConnected == true
    }

    private fun registerNetworkWatcher() {
        val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        netCallback = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) { ui.post { if (showingError) loadPortal() } }   // автоповтор после восстановления Wi-Fi
        }
        try { cm.registerDefaultNetworkCallback(netCallback!!) } catch (_: Exception) { netCallback = null }
    }

    // ---------- прочее ----------
    private fun has(p: String) = ContextCompat.checkSelfPermission(this, p) == PackageManager.PERMISSION_GRANTED
    private fun sizeOf(u: Uri): Long = try {
        contentResolver.query(u, arrayOf(OpenableColumns.SIZE), null, null, null)?.use { if (it.moveToFirst()) it.getLong(0) else 0L } ?: 0L
    } catch (_: Exception) { 0L }

    override fun onSaveInstanceState(outState: Bundle) { super.onSaveInstanceState(outState); webView.saveState(outState) }
    override fun onResume() { super.onResume(); webView.onResume() }
    override fun onPause() { webView.onPause(); CookieManager.getInstance().flush(); super.onPause() }
    override fun onDestroy() {
        ui.removeCallbacksAndMessages(null)
        try { netCallback?.let { (getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager).unregisterNetworkCallback(it) } } catch (_: Exception) {}
        (webView.parent as? ViewGroup)?.removeView(webView); webView.stopLoading(); webView.destroy()
        super.onDestroy()
    }

    companion object {
        private const val LOAD_TIMEOUT_MS = 30_000L
        private const val MAX_FILE_BYTES = 20L * 1024 * 1024
    }
}
