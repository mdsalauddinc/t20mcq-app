package com.t20mcq.offline

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.webkit.CookieManager
import android.webkit.WebResourceResponse
import java.io.ByteArrayInputStream
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors

class OfflineCacheManager(private val context: Context) {

    private val cacheDir = File(context.filesDir, "t20mcq_offline_cache").apply { mkdirs() }
    private val executor = Executors.newFixedThreadPool(3)
    private val inFlight = ConcurrentHashMap.newKeySet<String>()

    fun isOnline(): Boolean {
        val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        val net = cm.activeNetwork ?: return false
        val caps = cm.getNetworkCapabilities(net) ?: return false
        return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) &&
            caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
    }

    fun isT20McqHost(host: String?): Boolean {
        return host == "t20mcq.com" || host == "www.t20mcq.com"
    }

    fun requiresInternetOnly(url: String): Boolean {
        val lower = url.lowercase()
        return lower.contains("/live-exam/") && (lower.contains("/start") || lower.contains("/submit") || lower.contains("/retake")) ||
            lower.contains("/bkash") ||
            lower.contains("/nagad") ||
            lower.contains("/checkout") ||
            lower.contains("/payment") ||
            lower.contains("/course/") && lower.contains("/enroll")
    }

    fun shouldCacheUrl(url: String): Boolean {
        val lower = url.lowercase()
        if (!lower.startsWith("https://t20mcq.com") && !lower.startsWith("https://www.t20mcq.com")) {
            return false
        }
        if (requiresInternetOnly(lower)) return false
        if (lower.contains("/admin") || lower.contains("/logout") || lower.contains("/auth/")) {
            return false
        }
        return true
    }

    fun cacheInBackground(url: String) {
        if (!shouldCacheUrl(url)) return
        if (!inFlight.add(url)) return

        executor.execute {
            try {
                fetchAndSave(url, followAssets = isHtmlPageUrl(url))
            } catch (_: Exception) {
            } finally {
                inFlight.remove(url)
            }
        }
    }

    fun prefetchCorePages() {
        if (!isOnline()) return
        val coreUrls = listOf(
            "https://t20mcq.com/",
            "https://t20mcq.com/mcq",
            "https://t20mcq.com/question-bank",
            "https://t20mcq.com/notes",
            "https://t20mcq.com/omr-sheets",
            "https://t20mcq.com/live-exam",
            "https://t20mcq.com/blog"
        )
        coreUrls.forEach { cacheInBackground(it) }
    }

    private fun isHtmlPageUrl(url: String): Boolean {
        val path = URL(url).path.lowercase()
        return !path.endsWith(".css") && !path.endsWith(".js") && !path.endsWith(".png") &&
            !path.endsWith(".jpg") && !path.endsWith(".jpeg") && !path.endsWith(".svg") &&
            !path.endsWith(".webp") && !path.endsWith(".woff2") && !path.endsWith(".pdf")
    }

    private fun fetchAndSave(urlStr: String, followAssets: Boolean) {
        val conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            connectTimeout = 10000
            readTimeout = 12000
            instanceFollowRedirects = true
            setRequestProperty(
                "User-Agent",
                "Mozilla/5.0 (Linux; Android 13; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36"
            )
            val cookie = CookieManager.getInstance().getCookie(urlStr)
            if (!cookie.isNullOrBlank()) {
                setRequestProperty("Cookie", cookie)
            }
        }

        try {
            if (conn.responseCode !in 200..299) return
            val bytes = conn.inputStream.readBytes()
            if (bytes.isEmpty()) return

            val contentType = conn.contentType ?: guessMimeType(urlStr)
            val mime = contentType.substringBefore(';').trim()
            val key = sha256(normalizeUrl(urlStr))

            File(cacheDir, "$key.dat").writeBytes(bytes)
            File(cacheDir, "$key.mime").writeText(mime)

            if (followAssets && mime.contains("text/html")) {
                val html = String(bytes, Charsets.UTF_8)
                extractAssetUrls(html).forEach { assetUrl ->
                    if (!File(cacheDir, "${sha256(normalizeUrl(assetUrl))}.dat").exists()) {
                        cacheInBackground(assetUrl)
                    }
                }
            }
        } finally {
            conn.disconnect()
        }
    }

    private fun extractAssetUrls(html: String): List<String> {
        val regex = Regex("""(?:href|src)=["'](https://(?:www\.)?t20mcq\.com/build/assets/[^"']+|/build/assets/[^"']+)["']""")
        return regex.findAll(html)
            .map { match ->
                val raw = match.groupValues[1]
                if (raw.startsWith("/")) "https://t20mcq.com$raw" else raw
            }
            .distinct()
            .take(15)
            .toList()
    }

    fun getCachedResponse(urlStr: String): WebResourceResponse? {
        val key = sha256(normalizeUrl(urlStr))
        val dataFile = File(cacheDir, "$key.dat")
        val mimeFile = File(cacheDir, "$key.mime")
        if (!dataFile.exists()) return null

        val mime = if (mimeFile.exists()) mimeFile.readText().trim() else guessMimeType(urlStr)
        val encoding = if (mime.startsWith("text/") || mime.contains("javascript") || mime.contains("json")) "UTF-8" else null
        return WebResourceResponse(mime, encoding, dataFile.inputStream())
    }

    fun buildOfflineNoticeResponse(reasonTitle: String, reasonBody: String): WebResourceResponse {
        val html = """
            <!DOCTYPE html>
            <html lang="bn">
            <head>
              <meta charset="utf-8" />
              <meta name="viewport" content="width=device-width, initial-scale=1.0" />
              <style>
                body { font-family: system-ui, -apple-system, sans-serif; background: #F1F5F9; margin: 0; padding: 24px; display: flex; min-height: 90vh; align-items: center; justify-content: center; }
                .card { background: #FFF; border-radius: 16px; padding: 24px; max-width: 420px; width: 100%; box-shadow: 0 4px 20px rgba(0,0,0,0.08); text-align: center; }
                .icon { font-size: 44px; margin-bottom: 12px; }
                h2 { color: #123C69; margin: 0 0 10px; font-size: 20px; }
                p { color: #475569; font-size: 14px; line-height: 1.6; margin: 0 0 20px; }
                .btn { display: inline-block; background: #123C69; color: #FFF; padding: 12px 22px; border-radius: 10px; text-decoration: none; font-weight: 700; font-size: 14px; margin: 4px; border: none; }
                .btn-sec { background: #E2E8F0; color: #0F172A; }
              </style>
            </head>
            <body>
              <div class="card">
                <div class="icon">📶</div>
                <h2>$reasonTitle</h2>
                <p>$reasonBody</p>
                <button class="btn btn-sec" onclick="history.back()">← Back</button>
                <button class="btn" onclick="location.reload()">Retry</button>
              </div>
            </body>
            </html>
        """.trimIndent()
        return WebResourceResponse("text/html", "UTF-8", ByteArrayInputStream(html.toByteArray(Charsets.UTF_8)))
    }

    private fun normalizeUrl(url: String): String {
        return url.substringBefore('#').trimEnd('/')
    }

    private fun guessMimeType(url: String): String {
        val lower = url.lowercase()
        return when {
            lower.endsWith(".css") -> "text/css"
            lower.endsWith(".js") -> "application/javascript"
            lower.endsWith(".png") -> "image/png"
            lower.endsWith(".jpg") || lower.endsWith(".jpeg") -> "image/jpeg"
            lower.endsWith(".svg") -> "image/svg+xml"
            lower.endsWith(".webp") -> "image/webp"
            lower.endsWith(".json") -> "application/json"
            else -> "text/html"
        }
    }

    private fun sha256(input: String): String {
        val digest = MessageDigest.getInstance("SHA-256").digest(input.toByteArray(Charsets.UTF_8))
        return digest.joinToString("") { "%02x".format(it) }
    }
}
