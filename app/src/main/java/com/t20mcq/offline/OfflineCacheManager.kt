package com.t20mcq.offline

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.webkit.CookieManager
import android.webkit.WebResourceResponse
import java.io.ByteArrayInputStream
import java.io.File
import java.net.HttpURLConnection
import java.net.URI
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger

class OfflineCacheManager(private val context: Context) {

    private val cacheDir = File(context.filesDir, "t20mcq_offline_v2").apply { mkdirs() }
    private val singleExecutor = Executors.newFixedThreadPool(3)
    private val crawlExecutor = Executors.newFixedThreadPool(4)

    private val inFlight = ConcurrentHashMap.newKeySet<String>()
    private val crawledUrls = ConcurrentHashMap.newKeySet<String>()
    private val crawlRunning = AtomicBoolean(false)
    private val savedPagesCount = AtomicInteger(countCachedHtmlFiles())

    private val chromeMobileUA =
        "Mozilla/5.0 (Linux; Android 13; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36"

    private fun countCachedHtmlFiles(): Int {
        return cacheDir.listFiles { f -> f.name.endsWith(".mime") }
            ?.count { runCatching { it.readText().contains("text/html") }.getOrDefault(false) }
            ?: 0
    }

    fun getSavedPagesCount(): Int = savedPagesCount.get()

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

    /**
     * Block the website's own /sw.js and /asset/js/offline/offline.js so it NEVER
     * hijacks offline pages with "This page isn't saved for offline reading".
     */
    fun isWebsiteManualOfflineScript(url: String): Boolean {
        val path = runCatching { URL(url).path.lowercase() }.getOrDefault("")
        return path == "/sw.js" || path.endsWith("/offline.js") || path == "/offline"
    }

    fun buildUnregisterSwResponse(): WebResourceResponse {
        val js = """
            self.addEventListener('install', function() { self.skipWaiting(); });
            self.addEventListener('activate', function(e) {
                e.waitUntil(
                    caches.keys().then(function(names) {
                        return Promise.all(names.map(function(n) { return caches.delete(n); }));
                    }).then(function() { return self.registration.unregister(); })
                );
            });
        """.trimIndent()
        return WebResourceResponse("application/javascript", "UTF-8", ByteArrayInputStream(js.toByteArray(Charsets.UTF_8)))
    }

    fun buildEmptyJsResponse(): WebResourceResponse {
        return WebResourceResponse("application/javascript", "UTF-8", ByteArrayInputStream("/* native offline active */".toByteArray(Charsets.UTF_8)))
    }

    fun isLoginOrRegisterUrl(url: String): Boolean {
        val path = runCatching { URL(url).path.lowercase() }.getOrDefault("")
        return path == "/user/login" ||
            path == "/user/register" ||
            path == "/login" ||
            path == "/register" ||
            path.startsWith("/forgot-password") ||
            path.startsWith("/reset-password") ||
            path.startsWith("/auth/")
    }

    fun isLiveExamAttendUrl(url: String): Boolean {
        val path = runCatching { URL(url).path.lowercase() }.getOrDefault("")
        if (!path.startsWith("/live-exam/")) return false
        // Retake under Archives works 100% offline (retake, retake/start, result, merit-list).
        // Only attending an active Live Exam requires internet.
        if (path.endsWith("/retake") || path.endsWith("/retake/start")) return false
        return path.indexOf("/live-exam/", startIndex = 1) != -1 || // /live-exam/category/.../subject/.../live-exam/{slug}
            path.endsWith("/start") ||
            path.endsWith("/submit") ||
            path.endsWith("/omr/start")
    }

    fun isPaymentOrPurchaseUrl(url: String): Boolean {
        val lower = url.lowercase()
        return lower.contains("/bkash") ||
            lower.contains("/nagad") ||
            lower.contains("/checkout") ||
            lower.contains("/payment") ||
            lower.contains("/purchase-course") ||
            (lower.contains("/course/") && lower.contains("/enroll"))
    }

    fun requiresInternetOnly(url: String): Boolean {
        val lower = url.lowercase()
        return isLiveExamAttendUrl(url) ||
            isLoginOrRegisterUrl(url) ||
            isPaymentOrPurchaseUrl(url) ||
            lower.contains("/self-test/generate") ||
            lower.contains("/ai/explain")
    }

    fun buildOfflineNoticeForUrl(url: String): WebResourceResponse {
        return when {
            isLoginOrRegisterUrl(url) -> buildOfflineNoticeResponse(
                "লগইন / রেজিস্ট্রেশন-এর জন্য ইন্টারনেট প্রয়োজন",
                "নতুন অ্যাকাউন্ট খুলতে বা লগইন করতে (Google, Email, Mobile) ইন্টারনেট চালু করুন। বাকি সব স্টাডি কনটেন্ট অফলাইনেই ব্যবহার করা যাবে!"
            )
            isLiveExamAttendUrl(url) -> buildOfflineNoticeResponse(
                "লাইভ পরীক্ষায় অংশগ্রহণের জন্য ইন্টারনেট প্রয়োজন",
                "লাইভ পরীক্ষা (Live Exam) দিতে ইন্টারনেট চালু করুন। তবে Routine, Archive, Fav, Syllabus ও Merit List আপনি অফলাইনেই দেখতে পারবেন!"
            )
            isPaymentOrPurchaseUrl(url) -> buildOfflineNoticeResponse(
                "কোর্স কেনার জন্য ইন্টারনেট প্রয়োজন",
                "Course Purchase (bKash/Nagad)-এর জন্য ইন্টারনেট চালু করুন।"
            )
            else -> buildOfflineNoticeResponse(
                "ইন্টারনেট সংযোগ প্রয়োজন",
                "এই ফিচারটির জন্য ইন্টারনেট চালু করুন। বাকি MCQ, Question Bank, Notes ও Live MCQ (Routine, Archive, Fav, Syllabus, Merit List) অফলাইনেই কাজ করবে!"
            )
        }
    }

    fun shouldCacheUrl(url: String): Boolean {
        val lower = url.lowercase()
        if (!lower.startsWith("https://t20mcq.com") && !lower.startsWith("https://www.t20mcq.com")) {
            return false
        }
        if (isWebsiteManualOfflineScript(lower)) return false
        if (requiresInternetOnly(lower)) return false
        if (lower.contains("/admin") || lower.contains("/logout") || lower.contains("/auth/") || lower.contains("/user/login") || lower.contains("/user/register")) {
            return false
        }
        return true
    }

    fun cacheSingleInBackground(url: String) {
        if (!shouldCacheUrl(url)) return
        val normalized = normalizeUrl(url)
        if (!inFlight.add(normalized)) return

        singleExecutor.execute {
            try {
                fetchAndSave(url, discoverSubResources = true)
            } catch (_: Exception) {
            } finally {
                inFlight.remove(normalized)
            }
        }
    }

    /**
     * Deep automatic background sync: crawls Categories -> Subjects -> Chapters (MCQ),
     * Question Bank units & papers, Notes, OMR Sheets, and Blog pages automatically
     * without requiring the user to press "Save for offline" anywhere.
     */
    fun startAutomaticOfflineSync(
        forceRefresh: Boolean = false,
        onProgress: (saved: Int, syncing: Boolean) -> Unit
    ) {
        if (!isOnline()) {
            onProgress(savedPagesCount.get(), false)
            return
        }
        if (!crawlRunning.compareAndSet(false, true)) return

        if (forceRefresh) {
            crawledUrls.clear()
        }

        crawlExecutor.execute {
            val queue = ConcurrentLinkedQueue<String>()
            val seeds = listOf(
                "https://t20mcq.com/",
                "https://t20mcq.com/mcq",
                "https://t20mcq.com/question-bank",
                "https://t20mcq.com/notes",
                "https://t20mcq.com/live-exam",
                "https://t20mcq.com/live-exam/corrections",
                "https://t20mcq.com/user/favourites",
                "https://t20mcq.com/top-scorers/daily",
                "https://t20mcq.com/omr-sheets",
                "https://t20mcq.com/model-test",
                "https://t20mcq.com/blog"
            )
            seeds.forEach {
                val n = normalizeUrl(it)
                if (crawledUrls.add(n)) queue.add(it)
            }

            val maxPagesPerSession = 600
            var processed = 0

            try {
                onProgress(savedPagesCount.get(), true)

                while (processed < maxPagesPerSession && isOnline()) {
                    val url = queue.poll() ?: break
                    processed++

                    val links = try {
                        fetchAndSave(url, discoverSubResources = true)
                    } catch (_: Exception) {
                        emptyList()
                    }

                    for (nextUrl in links) {
                        if (isCrawlableStudyPage(nextUrl)) {
                            val norm = normalizeUrl(nextUrl)
                            if (crawledUrls.add(norm)) {
                                queue.add(nextUrl)
                            }
                        }
                    }

                    if (processed % 3 == 0) {
                        onProgress(savedPagesCount.get(), true)
                    }
                }
            } finally {
                crawlRunning.set(false)
                onProgress(savedPagesCount.get(), false)
            }
        }
    }

    private fun isCrawlableStudyPage(url: String): Boolean {
        if (!shouldCacheUrl(url)) return false
        val path = runCatching { URL(url).path.lowercase() }.getOrDefault("")
        if (path.endsWith(".pdf") || path.endsWith(".jpg") || path.endsWith(".png") ||
            path.endsWith(".jpeg") || path.endsWith(".webp") || path.endsWith(".svg") ||
            path.endsWith(".css") || path.endsWith(".js")
        ) {
            return false
        }
        return path.startsWith("/mcq") ||
            path.startsWith("/question-bank") ||
            path.startsWith("/notes") ||
            path.startsWith("/live-exam") ||
            path.startsWith("/model-test") ||
            path.startsWith("/user/favourites") ||
            path.startsWith("/top-scorers") ||
            path.startsWith("/omr-sheets") ||
            path.startsWith("/blog")
    }

    private fun fetchAndSave(urlStr: String, discoverSubResources: Boolean): List<String> {
        val conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            connectTimeout = 9000
            readTimeout = 12000
            instanceFollowRedirects = true
            setRequestProperty("User-Agent", chromeMobileUA)
            if (urlStr.lowercase().endsWith("/retake/start")) {
                setRequestProperty("Accept", "application/json")
            }
            val cookie = CookieManager.getInstance().getCookie(urlStr)
            if (!cookie.isNullOrBlank()) {
                setRequestProperty("Cookie", cookie)
            }
        }

        val discoveredPageLinks = mutableListOf<String>()

        try {
            if (conn.responseCode !in 200..299) return emptyList()
            val bytes = conn.inputStream.readBytes()
            if (bytes.isEmpty()) return emptyList()

            val contentType = conn.contentType ?: guessMimeType(urlStr)
            val mime = contentType.substringBefore(';').trim()

            // Never cache an HTML login redirect as /retake/start JSON
            if (urlStr.lowercase().endsWith("/retake/start") && !mime.contains("json")) {
                return emptyList()
            }

            val normKey = sha256(normalizeUrl(urlStr))
            val pathOnlyKey = sha256(normalizePathOnly(urlStr))

            val existedBefore = File(cacheDir, "$normKey.dat").exists()
            File(cacheDir, "$normKey.dat").writeBytes(bytes)
            File(cacheDir, "$normKey.mime").writeText(mime)

            // Also save a path-only fallback copy when no query string or page=1
            if (!urlStr.contains("?page=") || urlStr.contains("page=1")) {
                if (pathOnlyKey != normKey && !File(cacheDir, "$pathOnlyKey.dat").exists()) {
                    File(cacheDir, "$pathOnlyKey.dat").writeBytes(bytes)
                    File(cacheDir, "$pathOnlyKey.mime").writeText(mime)
                }
            }

            if (!existedBefore && mime.contains("text/html")) {
                savedPagesCount.incrementAndGet()
            }

            if (discoverSubResources && mime.contains("text/html")) {
                val html = String(bytes, Charsets.UTF_8)

                // Cache CSS, JS, and essential same-origin assets immediately
                extractAssets(html, urlStr).forEach { assetUrl ->
                    val assetKey = sha256(normalizeUrl(assetUrl))
                    if (!File(cacheDir, "$assetKey.dat").exists()) {
                        cacheSingleInBackground(assetUrl)
                    }
                }

                // Collect links to Categories, Subjects, Chapters, Question Banks, Notes, and Archive exams
                val studyLinks = extractStudyLinks(html, urlStr)
                discoveredPageLinks.addAll(studyLinks)

                // If this page links to or IS a /live-exam/{slug}/retake page, also auto-cache its
                // /retake/start JSON + /result + /merit-list so Archive Retake works 100% offline!
                val retakeSlugs = LinkedHashSet<String>()
                val selfMatch = Regex("""^https://(?:www\.)?t20mcq\.com/live-exam/([^/?#]+)/retake$""", RegexOption.IGNORE_CASE)
                    .find(normalizeUrl(urlStr))
                if (selfMatch != null) retakeSlugs.add(selfMatch.groupValues[1])

                val linkRegex = Regex("""^https://(?:www\.)?t20mcq\.com/live-exam/([^/?#]+)/(?:retake|result|merit-list)$""", RegexOption.IGNORE_CASE)
                for (lnk in studyLinks) {
                    val m = linkRegex.find(normalizeUrl(lnk))
                    if (m != null) retakeSlugs.add(m.groupValues[1])
                }

                for (slug in retakeSlugs) {
                    discoveredPageLinks.add("https://t20mcq.com/live-exam/$slug/result")
                    discoveredPageLinks.add("https://t20mcq.com/live-exam/$slug/merit-list")
                    discoveredPageLinks.add("https://t20mcq.com/live-exam/$slug/retake")
                    val startJsonUrl = "https://t20mcq.com/live-exam/$slug/retake/start"
                    if (!File(cacheDir, "${sha256(normalizeUrl(startJsonUrl))}.dat").exists()) {
                        cacheSingleInBackground(startJsonUrl)
                    }
                }
            }
        } finally {
            conn.disconnect()
        }

        return discoveredPageLinks
    }

    private fun extractAssets(html: String, baseUrl: String): List<String> {
        val regex = Regex("""(?:href|src)=["']([^"'#]+(?:\.css|\.js|\.png|\.jpg|\.jpeg|\.svg|\.webp|\.woff2)(?:\?[^"']*)?)["']""", RegexOption.IGNORE_CASE)
        val out = LinkedHashSet<String>()
        for (m in regex.findAll(html)) {
            val resolved = resolveUrl(baseUrl, m.groupValues[1]) ?: continue
            if (resolved.startsWith("https://t20mcq.com") || resolved.startsWith("https://www.t20mcq.com")) {
                if (!isWebsiteManualOfflineScript(resolved)) {
                    out.add(resolved)
                }
            }
            if (out.size >= 25) break
        }
        return out.toList()
    }

    private fun extractStudyLinks(html: String, baseUrl: String): List<String> {
        val regex = Regex("""href=["']([^"'#]+)["']""", RegexOption.IGNORE_CASE)
        val out = LinkedHashSet<String>()
        for (m in regex.findAll(html)) {
            val raw = m.groupValues[1].trim()
            if (raw.isEmpty() || raw.startsWith("javascript:") || raw.startsWith("mailto:") || raw.startsWith("tel:")) continue
            val resolved = resolveUrl(baseUrl, raw) ?: continue
            if (isCrawlableStudyPage(resolved)) {
                out.add(resolved)
            }
        }
        return out.toList()
    }

    private fun resolveUrl(baseUrl: String, relative: String): String? {
        return try {
            val resolved = URI(baseUrl).resolve(relative.replace(" ", "%20")).toString()
            resolved.substringBefore('#')
        } catch (_: Exception) {
            null
        }
    }

    fun getCachedResponse(urlStr: String): WebResourceResponse? {
        val exactKey = sha256(normalizeUrl(urlStr))
        val exactFile = File(cacheDir, "$exactKey.dat")
        if (exactFile.exists()) {
            return responseFromFile(exactFile, File(cacheDir, "$exactKey.mime"), urlStr)
        }

        val pathKey = sha256(normalizePathOnly(urlStr))
        val pathFile = File(cacheDir, "$pathKey.dat")
        if (pathFile.exists()) {
            return responseFromFile(pathFile, File(cacheDir, "$pathKey.mime"), urlStr)
        }

        return null
    }

    private fun responseFromFile(dataFile: File, mimeFile: File, urlStr: String): WebResourceResponse {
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
                body { font-family: system-ui, -apple-system, sans-serif; background: #F1F5F9; margin: 0; padding: 24px; display: flex; min-height: 85vh; align-items: center; justify-content: center; }
                .card { background: #FFF; border-radius: 16px; padding: 24px; max-width: 420px; width: 100%; box-shadow: 0 6px 24px rgba(15,23,42,0.08); text-align: center; }
                .icon { font-size: 46px; margin-bottom: 12px; }
                h2 { color: #123C69; margin: 0 0 10px; font-size: 20px; }
                p { color: #475569; font-size: 14px; line-height: 1.65; margin: 0 0 20px; }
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
                <button class="btn" onclick="location.href='https://t20mcq.com/mcq'">MCQ Practice</button>
              </div>
            </body>
            </html>
        """.trimIndent()
        return WebResourceResponse("text/html", "UTF-8", ByteArrayInputStream(html.toByteArray(Charsets.UTF_8)))
    }

    private fun normalizeUrl(url: String): String {
        return url.substringBefore('#')
            .replace("https://www.t20mcq.com", "https://t20mcq.com")
            .trimEnd('/')
    }

    private fun normalizePathOnly(url: String): String {
        return normalizeUrl(url).substringBefore('?').trimEnd('/')
    }

    private fun guessMimeType(url: String): String {
        val lower = url.lowercase().substringBefore('?')
        return when {
            lower.endsWith(".css") -> "text/css"
            lower.endsWith(".js") -> "application/javascript"
            lower.endsWith(".png") -> "image/png"
            lower.endsWith(".jpg") || lower.endsWith(".jpeg") -> "image/jpeg"
            lower.endsWith(".svg") -> "image/svg+xml"
            lower.endsWith(".webp") -> "image/webp"
            lower.endsWith(".woff2") -> "font/woff2"
            lower.endsWith(".json") -> "application/json"
            else -> "text/html"
        }
    }

    private fun sha256(input: String): String {
        val digest = MessageDigest.getInstance("SHA-256").digest(input.toByteArray(Charsets.UTF_8))
        return digest.joinToString("") { "%02x".format(it) }
    }
}
