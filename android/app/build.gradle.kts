import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val localProps = Properties().apply { val f = rootProject.file("local.properties"); if (f.exists()) f.inputStream().use { load(it) } }
fun prop(name: String, def: String) = (project.findProperty(name) as String?) ?: def

android {
    namespace = "ru.college.platform"
    compileSdk = 34

    defaultConfig {
        applicationId = "ru.college.platform"
        minSdk = 26                 // Android 8.0 (ТЗ 10)
        targetSdk = 34              // выбирается отдельно от minSdk
        versionCode = 1
        versionName = "1.0.0"
        buildConfigField("String", "PORTAL_URL", "\"${prop("portalUrl", "https://platform.example/")}\"")
        buildConfigField("String", "TRUSTED_HOSTS", "\"${prop("trustedHosts", "platform.example")}\"")
        buildConfigField("String", "GEO_MODULES", "\"${prop("geoModules", "practice")}\"")
    }

    signingConfigs {
        create("release") {
            val store = localProps.getProperty("RELEASE_STORE_FILE")
            if (store != null) {
                storeFile = file(store)
                storePassword = localProps.getProperty("RELEASE_STORE_PASSWORD")
                keyAlias = localProps.getProperty("RELEASE_KEY_ALIAS")
                keyPassword = localProps.getProperty("RELEASE_KEY_PASSWORD")
            }
        }
    }

    buildTypes {
        debug {
            buildConfigField("String", "PORTAL_URL", "\"${prop("debugPortalUrl", "http://10.0.2.2:8765/")}\"")
            buildConfigField("String", "TRUSTED_HOSTS", "\"${prop("trustedHosts", "platform.example")},127.0.0.1,10.0.2.2\"")
            applicationIdSuffix = ".debug"
        }
        release {
            isMinifyEnabled = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            if (localProps.getProperty("RELEASE_STORE_FILE") != null) signingConfig = signingConfigs.getByName("release")
        }
    }
    buildFeatures { buildConfig = true }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
    kotlinOptions { jvmTarget = "17" }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.webkit:webkit:1.11.0")
    implementation("androidx.activity:activity-ktx:1.9.1")
}
