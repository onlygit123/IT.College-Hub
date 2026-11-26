package ru.college.platform

import android.net.Uri

/**
 * Allowlist навигации (ТЗ 9): проверяются схема, домен и путь каждого URL.
 * Всё, что не прошло проверку, не открывается внутри WebView.
 */
object UrlPolicy {
    /** Разрешённые префиксы путей на доверенном домене: портал, его статика и модули. */
    private val ALLOWED_PATHS = listOf("/modules/", "/css/", "/js/", "/fonts/", "/icon.svg", "/config.js", "/index.html")

    private val trustedHosts: Set<String> =
        BuildConfig.TRUSTED_HOSTS.split(",").map { it.trim().lowercase() }.filter { it.isNotEmpty() }.toSet()

    /** Модули, которым разрешена геолокация (подтверждённая бизнес-необходимость). Меняется в gradle.properties: geoModules. */
    private val geoModules: Set<String> =
        BuildConfig.GEO_MODULES.split(",").map { it.trim() }.filter { it.isNotEmpty() }.toSet()

    private fun schemeOk(uri: Uri): Boolean =
        uri.scheme == "https" || (BuildConfig.DEBUG && uri.scheme == "http")

    private fun isLocalIp(host: String): Boolean =
        host.startsWith("10.") ||
        host.startsWith("192.168.") ||
        Regex("^172\\.(1[6-9]|2[0-9]|3[0-1])\\.").containsMatchIn(host)

    /** URL принадлежит доверенному origin (без проверки пути) — для разрешений камеры/GPS. */
    fun isTrustedOrigin(uri: Uri?): Boolean {
        val host = uri?.host?.lowercase() ?: return false
        return uri.scheme == "https" && (host in trustedHosts || isLocalIp(host))
    }


    /** URL можно открыть внутри WebView. */
    fun isAllowedInWebView(uri: Uri): Boolean {
        if (!isTrustedOrigin(uri)) return false
        val p = uri.path.orEmpty().ifEmpty { "/" }
        if (p.contains("..")) return false
        return p == "/" || ALLOWED_PATHS.any { p.startsWith(it) }
    }

    fun isModulePath(uri: Uri?): Boolean = uri?.path.orEmpty().startsWith("/modules/")

    fun moduleId(uri: Uri?): String? =
        uri?.path.orEmpty().removePrefix("/modules/").substringBefore('/').takeIf { it.isNotEmpty() && isModulePath(uri) }

    fun geoAllowed(uri: Uri?): Boolean = isTrustedOrigin(uri) && moduleId(uri) in geoModules

    /** Внешние ссылки открываются системным браузером только по https. */
    fun isExternalHttps(uri: Uri): Boolean = uri.scheme == "https" && !uri.host.isNullOrEmpty()
}
