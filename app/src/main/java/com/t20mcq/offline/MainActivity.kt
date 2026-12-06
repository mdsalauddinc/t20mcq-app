package com.t20mcq.offline

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.Dialog
import android.app.DownloadManager
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Bundle
import android.os.Environment
import android.os.Message
import android.provider.MediaStore
import android.view.View
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.PermissionRequest
import android.webkit.ServiceWorkerClient
import android.webkit.ServiceWorkerController
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout
import com.google.android.material.bottomnavigation.BottomNavigationView
import java.io.File

class MainActivity : AppCompatActivity() {

    private lateinit var rootContainer: LinearLayout
    private lateinit var webView: WebView
    private lateinit var swipeRefresh: SwipeRefreshLayout
    private lateinit var progressBar: ProgressBar
    private lateinit var statusBanner: LinearLayout
    private lateinit var statusBannerText: TextView
    private lateinit var statusBannerAction: TextView
    private lateinit var bottomNav: BottomNavigationView
    private lateinit var cacheManager: OfflineCacheManager

    private var fileUploadCallback: ValueCallback<Array<Uri>>? = null
    private var cameraImageUri: Uri? = null
    private var pendingPermissionRequest: PermissionRequest? = null
    private var isSyncingNow = false
    private var suppressNavSelection = false

    private val homeUrl = "https://t20mcq.com/"
    private val chromeMobileUserAgent =
        "Mozilla/5.0 (Linux; Android 13; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36"

    private val fileChooserLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val callback = fileUploadCallback
        fileUploadCallback = null
        if (callback == null) return@registerForActivityResult

        if (result.resultCode != Activity.RESULT_OK) {
            callback.onReceiveValue(null)
            return@registerForActivityResult
        }

        val data = result.data
        val uris: Array<Uri>? = when {
            data?.clipData != null -> {
                val count = data.clipData!!.itemCount
                Array(count) { i -> data.clipData!!.getItemAt(i).uri }
            }
            data?.data != null -> arrayOf(data.data!!)
            cameraImageUri != null -> arrayOf(cameraImageUri!!)
            else -> null
        }
        callback.onReceiveValue(uris)
    }

    private val cameraPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        val req = pendingPermissionRequest
        pendingPermissionRequest = null
        if (granted) {
            req?.grant(req.resources)
        } else {
            req?.deny()
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        setContentView(R.layout.activity_main)

        WindowInsetsControllerCompat(window, window.decorView).isAppearanceLightStatusBars = false

        rootContainer = findViewById(R.id.rootContainer)
        webView = findViewById(R.id.webView)
        swipeRefresh = findViewById(R.id.swipeRefresh)
        progressBar = findViewById(R.id.progressBar)
        statusBanner = findViewById(R.id.statusBanner)
        statusBannerText = findViewById(R.id.statusBannerText)
        statusBannerAction = findViewById(R.id.statusBannerAction)
        bottomNav = findViewById(R.id.bottomNav)
        cacheManager = OfflineCacheManager(this)

        applySystemBarInsets()
        disableWebsiteServiceWorker()
        configureCookies()
        configureWebView()
        configureSwipeRefresh()
        configureBottomNav()
        configureBackNavigation()

        statusBannerAction.setOnClickListener {
            updateStatusBanner()
            webView.reload()
            triggerBackgroundSync(forceRefresh = false)
        }

        val initialUrl = intent?.dataString?.takeIf { it.startsWith("https://t20mcq.com") } ?: homeUrl
        updateStatusBanner()
        webView.loadUrl(initialUrl)

        triggerBackgroundSync(forceRefresh = false)
    }

    /**
     * Fixes Android 15 edge-to-edge overlap so top banner/header NEVER overlaps
     * clock, Wi-Fi, or battery icons and bottom nav sits above gesture bar.
     */
    private fun applySystemBarInsets() {
        ViewCompat.setOnApplyWindowInsetsListener(rootContainer) { view, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            insets
        }
    }

    /**
     * Intercepts any lingering Service Worker requests from t20mcq.com/sw.js so
     * the website's manual "Save for offline" page NEVER hijacks our native cache.
     */
    private fun disableWebsiteServiceWorker() {
        try {
            val swController = ServiceWorkerController.getInstance()
            swController.setServiceWorkerClient(object : ServiceWorkerClient() {
                override fun shouldInterceptRequest(request: WebResourceRequest): WebResourceResponse? {
                    val url = request.url.toString()
                    if (url.endsWith("/sw.js")) {
                        return cacheManager.buildUnregisterSwResponse()
                    }
                    if (!cacheManager.isOnline()) {
                        if (cacheManager.requiresInternetOnly(url)) {
                            return cacheManager.buildOfflineNoticeResponse(
                                "ইন্টারনেট সংযোগ প্রয়োজন",
                                "Live Exams এবং Course Purchase (bKash/Nagad)-এর জন্য ইন্টারনেট চালু করুন।"
                            )
                        }
                        return cacheManager.getCachedResponse(url)
                    }
                    return null
                }
            })
        } catch (_: Exception) {
        }
    }

    private fun configureCookies() {
        val cookieManager = CookieManager.getInstance()
        cookieManager.setAcceptCookie(true)
        cookieManager.setAcceptThirdPartyCookies(webView, true)
    }

    private fun configureBottomNav() {
        bottomNav.setOnItemSelectedListener { item ->
            if (suppressNavSelection) return@setOnItemSelectedListener true
            val targetUrl = when (item.itemId) {
                R.id.nav_home -> "https://t20mcq.com/"
                R.id.nav_mcq -> "https://t20mcq.com/mcq"
                R.id.nav_qbank -> "https://t20mcq.com/question-bank"
                R.id.nav_notes -> "https://t20mcq.com/notes"
                R.id.nav_exams -> "https://t20mcq.com/live-exam"
                else -> "https://t20mcq.com/"
            }
            webView.loadUrl(targetUrl)
            true
        }
    }

    private fun syncBottomNavSelection(url: String) {
        val path = runCatching { Uri.parse(url).path ?: "/" }.getOrDefault("/")
        val itemId = when {
            path.startsWith("/mcq") -> R.id.nav_mcq
            path.startsWith("/question-bank") -> R.id.nav_qbank
            path.startsWith("/notes") -> R.id.nav_notes
            path.startsWith("/live-exam") || path.startsWith("/model-test") -> R.id.nav_exams
            else -> R.id.nav_home
        }
        if (bottomNav.selectedItemId != itemId) {
            suppressNavSelection = true
            bottomNav.selectedItemId = itemId
            suppressNavSelection = false
        }
    }

    private fun triggerBackgroundSync(forceRefresh: Boolean) {
        if (!cacheManager.isOnline()) return
        cacheManager.startAutomaticOfflineSync(forceRefresh = forceRefresh) { saved, syncing ->
            runOnUiThread {
                isSyncingNow = syncing
                updateStatusBanner(savedCountOverride = saved)
            }
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun configureWebView() {
        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            allowFileAccess = true
            allowContentAccess = true
            loadWithOverviewMode = true
            useWideViewPort = true
            setSupportZoom(false)
            builtInZoomControls = false
            displayZoomControls = false
            javaScriptCanOpenWindowsAutomatically = true
            setSupportMultipleWindows(true)
            mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
            userAgentString = chromeMobileUserAgent
            cacheMode = if (cacheManager.isOnline()) {
                WebSettings.LOAD_DEFAULT
            } else {
                WebSettings.LOAD_CACHE_ELSE_NETWORK
            }
        }

        webView.setOnScrollChangeListener { _, _, scrollY, _, _ ->
            swipeRefresh.isEnabled = scrollY == 0
        }

        webView.setDownloadListener { url, userAgent, contentDisposition, mimetype, _ ->
            try {
                val fileName = URLUtil.guessFileName(url, contentDisposition, mimetype)
                val request = DownloadManager.Request(Uri.parse(url)).apply {
                    setMimeType(mimetype)
                    addRequestHeader("Cookie", CookieManager.getInstance().getCookie(url))
                    addRequestHeader("User-Agent", userAgent)
                    setTitle(fileName)
                    setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                    setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, fileName)
                }
                val dm = getSystemService(DOWNLOAD_SERVICE) as DownloadManager
                dm.enqueue(request)
                Toast.makeText(this, "Downloading $fileName...", Toast.LENGTH_SHORT).show()
            } catch (_: Exception) {
                startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
            }
        }

        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(
                view: WebView,
                request: WebResourceRequest
            ): Boolean {
                val uri = request.url
                val url = uri.toString()
                val scheme = uri.scheme?.lowercase() ?: ""

                if (scheme != "http" && scheme != "https") {
                    openExternalUri(uri)
                    return true
                }

                val host = uri.host?.lowercase() ?: ""
                if (host == "wa.me" || host == "api.whatsapp.com") {
                    openExternalUri(uri)
                    return true
                }

                // Never allow navigation to website's manual /offline page
                if (uri.path == "/offline") {
                    view.loadUrl(homeUrl)
                    return true
                }

                if (!cacheManager.isOnline() && cacheManager.requiresInternetOnly(url)) {
                    val notice = cacheManager.buildOfflineNoticeResponse(
                        "ইন্টারনেট সংযোগ প্রয়োজন",
                        "Live Exams এবং Course Purchase (bKash/Nagad)-এর জন্য ইন্টারনেট চালু করুন। বাকি MCQ, Question Bank ও Notes আপনি অফলাইনেই পড়তে পারবেন!"
                    )
                    view.loadDataWithBaseURL(url, notice.data.readBytes().toString(Charsets.UTF_8), "text/html", "UTF-8", null)
                    return true
                }

                return false
            }

            override fun shouldInterceptRequest(
                view: WebView,
                request: WebResourceRequest
            ): WebResourceResponse? {
                val url = request.url.toString()
                if (request.method != "GET") return null

                // Completely block website's manual Save-for-Offline Service Worker & script
                val path = request.url.path?.lowercase() ?: ""
                if (path == "/sw.js") {
                    return cacheManager.buildUnregisterSwResponse()
                }
                if (path.endsWith("/offline.js")) {
                    return cacheManager.buildEmptyJsResponse()
                }

                if (cacheManager.isOnline()) {
                    if (cacheManager.isT20McqHost(request.url.host)) {
                        cacheManager.cacheSingleInBackground(url)
                    }
                    return null
                }

                if (cacheManager.requiresInternetOnly(url)) {
                    return cacheManager.buildOfflineNoticeResponse(
                        "ইন্টারনেট সংযোগ প্রয়োজন",
                        "Live Exams এবং Course Purchase (bKash/Nagad)-এর জন্য ইন্টারনেট চালু করুন। বাকি MCQ, Question Bank ও Notes আপনি অফলাইনেই পড়তে পারবেন!"
                    )
                }

                return cacheManager.getCachedResponse(url)
            }

            override fun onPageFinished(view: WebView, url: String) {
                super.onPageFinished(view, url)
                swipeRefresh.isRefreshing = false
                progressBar.visibility = View.GONE
                CookieManager.getInstance().flush()
                syncBottomNavSelection(url)
                updateStatusBanner()

                // Unregister any old website SW & hide manual "Save for offline" buttons
                view.evaluateJavascript(
                    """
                    (function() {
                      if ('serviceWorker' in navigator) {
                        navigator.serviceWorker.getRegistrations().then(function(regs) {
                          regs.forEach(function(r) { r.unregister(); });
                        });
                      }
                      if ('caches' in window) {
                        caches.keys().then(function(keys) {
                          keys.forEach(function(k) { caches.delete(k); });
                        });
                      }
                      document.querySelectorAll('button, a').forEach(function(el) {
                        var t = (el.innerText || '').trim().toLowerCase();
                        if (t === 'save for offline' || t === 'saved offline' || t.indexOf('save for offline') !== -1) {
                          el.style.display = 'none';
                        }
                      });
                    })();
                    """.trimIndent(),
                    null
                )

                if (cacheManager.isOnline() && cacheManager.isT20McqHost(Uri.parse(url).host)) {
                    cacheManager.cacheSingleInBackground(url)
                    // After login/dashboard visit, re-sync with authenticated cookies to cache unlocked courses
                    if (url.contains("/dashboard") || url.contains("/auth/google/callback")) {
                        triggerBackgroundSync(forceRefresh = true)
                    }
                }
            }

            override fun onReceivedError(
                view: WebView,
                request: WebResourceRequest,
                error: WebResourceError
            ) {
                super.onReceivedError(view, request, error)
                if (!request.isForMainFrame) return

                val url = request.url.toString()
                val cached = cacheManager.getCachedResponse(url)
                if (cached != null) {
                    val html = cached.data.readBytes().toString(Charsets.UTF_8)
                    view.loadDataWithBaseURL(url, html, "text/html", "UTF-8", null)
                } else {
                    val notice = cacheManager.buildOfflineNoticeResponse(
                        "অফলাইন সিঙ্ক চলমান বা অসম্পূর্ণ",
                        "এই পেজটি এখনো ফোনে ডাউনলোড হয়নি। একবার ইন্টারনেট অন রাখলে অ্যাপটি স্বয়ংক্রিয়ভাবে সব MCQ, Question Bank ও Notes ব্যাকগ্রাউন্ডে সেভ করে নেবে।"
                    )
                    view.loadDataWithBaseURL(url, notice.data.readBytes().toString(Charsets.UTF_8), "text/html", "UTF-8", null)
                }
                swipeRefresh.isRefreshing = false
                progressBar.visibility = View.GONE
                updateStatusBanner()
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onProgressChanged(view: WebView, newProgress: Int) {
                if (newProgress in 1..99) {
                    progressBar.visibility = View.VISIBLE
                    progressBar.progress = newProgress
                } else {
                    progressBar.visibility = View.GONE
                }
            }

            override fun onPermissionRequest(request: PermissionRequest) {
                val wantsCamera = request.resources.contains(PermissionRequest.RESOURCE_VIDEO_CAPTURE)
                if (wantsCamera && ContextCompat.checkSelfPermission(
                        this@MainActivity,
                        Manifest.permission.CAMERA
                    ) != PackageManager.PERMISSION_GRANTED
                ) {
                    pendingPermissionRequest = request
                    cameraPermissionLauncher.launch(Manifest.permission.CAMERA)
                } else {
                    request.grant(request.resources)
                }
            }

            override fun onShowFileChooser(
                webView: WebView,
                filePathCallback: ValueCallback<Array<Uri>>,
                fileChooserParams: FileChooserParams
            ): Boolean {
                fileUploadCallback?.onReceiveValue(null)
                fileUploadCallback = filePathCallback

                val captureIntent = Intent(MediaStore.ACTION_IMAGE_CAPTURE)
                val photoFile = File.createTempFile("t20mcq_cam_", ".jpg", cacheDir)
                cameraImageUri = FileProvider.getUriForFile(
                    this@MainActivity,
                    "${packageName}.fileprovider",
                    photoFile
                )
                captureIntent.putExtra(MediaStore.EXTRA_OUTPUT, cameraImageUri)

                val contentIntent = fileChooserParams.createIntent()
                val chooser = Intent(Intent.ACTION_CHOOSER).apply {
                    putExtra(Intent.EXTRA_INTENT, contentIntent)
                    putExtra(Intent.EXTRA_INITIAL_INTENTS, arrayOf(captureIntent))
                }
                fileChooserLauncher.launch(chooser)
                return true
            }

            override fun onCreateWindow(
                view: WebView,
                isDialog: Boolean,
                isUserGesture: Boolean,
                resultMsg: Message
            ): Boolean {
                val popupWebView = WebView(this@MainActivity).apply {
                    settings.javaScriptEnabled = true
                    settings.domStorageEnabled = true
                    settings.userAgentString = chromeMobileUserAgent
                    CookieManager.getInstance().setAcceptThirdPartyCookies(this, true)
                }

                val dialog = Dialog(this@MainActivity, android.R.style.Theme_DeviceDefault_Light_NoActionBar_Fullscreen)
                dialog.setContentView(
                    popupWebView,
                    ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
                )

                popupWebView.webViewClient = object : WebViewClient() {
                    override fun onPageFinished(pv: WebView, url: String) {
                        CookieManager.getInstance().flush()
                        if (url.startsWith("https://t20mcq.com")) {
                            dialog.dismiss()
                            webView.loadUrl(url)
                            triggerBackgroundSync(forceRefresh = true)
                        }
                    }
                }
                popupWebView.webChromeClient = object : WebChromeClient() {
                    override fun onCloseWindow(window: WebView) {
                        dialog.dismiss()
                    }
                }

                val transport = resultMsg.obj as WebView.WebViewTransport
                transport.webView = popupWebView
                resultMsg.sendToTarget()
                dialog.show()
                return true
            }
        }
    }

    private fun configureSwipeRefresh() {
        swipeRefresh.setColorSchemeColors(0xFF123C69.toInt())
        swipeRefresh.setOnRefreshListener {
            updateStatusBanner()
            webView.reload()
            triggerBackgroundSync(forceRefresh = false)
        }
    }

    private fun configureBackNavigation() {
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.canGoBack()) {
                    webView.goBack()
                } else {
                    finish()
                }
            }
        })
    }

    private fun updateStatusBanner(savedCountOverride: Int? = null) {
        val online = cacheManager.isOnline()
        val saved = savedCountOverride ?: cacheManager.getSavedPagesCount()

        webView.settings.cacheMode = if (online) {
            WebSettings.LOAD_DEFAULT
        } else {
            WebSettings.LOAD_CACHE_ELSE_NETWORK
        }

        if (!online) {
            statusBanner.visibility = View.VISIBLE
            statusBanner.setBackgroundColor(0xFFD97706.toInt())
            statusBannerText.text = "Offline Mode · $saved pages ready offline"
            statusBannerAction.visibility = View.VISIBLE
        } else if (isSyncingNow) {
            statusBanner.visibility = View.VISIBLE
            statusBanner.setBackgroundColor(0xFF123C69.toInt())
            statusBannerText.text = "Auto-syncing offline library ($saved pages saved)..."
            statusBannerAction.visibility = View.GONE
        } else {
            statusBanner.visibility = View.GONE
        }
    }

    private fun openExternalUri(uri: Uri) {
        try {
            startActivity(Intent(Intent.ACTION_VIEW, uri))
        } catch (_: Exception) {
            Toast.makeText(this, "No app available to open link", Toast.LENGTH_SHORT).show()
        }
    }

    override fun onPause() {
        super.onPause()
        CookieManager.getInstance().flush()
    }
}
