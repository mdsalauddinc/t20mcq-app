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
import android.webkit.JavascriptInterface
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
import java.io.File

class MainActivity : AppCompatActivity() {

    private lateinit var rootContainer: LinearLayout
    private lateinit var webView: WebView
    private lateinit var swipeRefresh: SwipeRefreshLayout
    private lateinit var progressBar: ProgressBar
    private lateinit var statusBanner: LinearLayout
    private lateinit var statusBannerText: TextView
    private lateinit var statusBannerAction: TextView
    private lateinit var cacheManager: OfflineCacheManager

    private var fileUploadCallback: ValueCallback<Array<Uri>>? = null
    private var cameraImageUri: Uri? = null
    private var pendingPermissionRequest: PermissionRequest? = null
    private var isSyncingNow = false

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
        cacheManager = OfflineCacheManager(this)

        applySystemBarInsets()
        disableWebsiteServiceWorker()
        configureCookies()
        configureWebView()
        configureSwipeRefresh()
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
                            return cacheManager.buildOfflineNoticeForUrl(url)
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

        webView.addJavascriptInterface(object {
            @JavascriptInterface
            fun isOnline(): Boolean = cacheManager.isOnline()
        }, "T20OfflineBridge")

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
                    val notice = cacheManager.buildOfflineNoticeForUrl(url)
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
                    return cacheManager.buildOfflineNoticeForUrl(url)
                }

                return cacheManager.getCachedResponse(url)
            }

            override fun onPageFinished(view: WebView, url: String) {
                super.onPageFinished(view, url)
                swipeRefresh.isRefreshing = false
                progressBar.visibility = View.GONE
                CookieManager.getInstance().flush()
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

                // Inject offline Retake grading interceptor on /live-exam/{slug}/retake
                if (url.lowercase().contains("/live-exam/") && url.lowercase().substringBefore('?').trimEnd('/').endsWith("/retake")) {
                    injectOfflineRetakeGrader(view, url)
                }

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

    private fun injectOfflineRetakeGrader(view: WebView, pageUrl: String) {
        val js = """
            (function() {
              if (window.__t20OfflineRetakeHooked) return;
              window.__t20OfflineRetakeHooked = true;
              var form = document.getElementById('mcqForm');
              if (!form) return;

              form.addEventListener('submit', function(e) {
                var online = (window.T20OfflineBridge && typeof window.T20OfflineBridge.isOnline === 'function')
                  ? window.T20OfflineBridge.isOnline()
                  : navigator.onLine;
                if (online) return; // Online: let Laravel handle normally

                e.preventDefault();
                e.stopImmediatePropagation();

                try {
                  Object.keys(localStorage).forEach(function(k) {
                    if (k.indexOf('live_exam_retake_progress_') === 0) localStorage.removeItem(k);
                  });
                } catch (err) {}

                var fd = new FormData(form);
                var chosen = {};
                var timeTaken = parseInt(fd.get('time_taken') || '0', 10) || 0;
                fd.forEach(function(val, key) {
                  var m = key.match(/^answers\[(.+)\]$/);
                  if (m) chosen[m[1]] = String(val);
                });

                var slugMatch = location.pathname.match(/\/live-exam\/([^\/]+)\/retake/i);
                var slug = slugMatch ? slugMatch[1] : '';
                var resultUrl = 'https://t20mcq.com/live-exam/' + slug + '/result';

                fetch(resultUrl).then(function(r) {
                  if (!r.ok) throw new Error('no cached result');
                  return r.text();
                }).then(function(html) {
                  var doc = new DOMParser().parseFromString(html, 'text/html');
                  var cards = doc.querySelectorAll('.grid .p-5.rounded-xl');
                  var parsed = [];
                  cards.forEach(function(card, idx) {
                    var qEl = card.querySelector('.font-semibold.text-slate-900');
                    var lis = card.querySelectorAll('ul li');
                    var favBtn = card.querySelector('button[onclick*="favorite("]');
                    var qId = String(idx + 1);
                    if (favBtn) {
                      var idM = (favBtn.getAttribute('onclick') || '').match(/favorite\([^,]+,\s*(\d+)\)/);
                      if (idM) qId = idM[1];
                    }
                    var correct = 0;
                    var opts = [];
                    lis.forEach(function(li, i) {
                      opts.push(li.innerHTML);
                      if ((li.className || '').indexOf('bg-emerald-50') !== -1) correct = i + 1;
                    });
                    var expEl = card.querySelector('.bg-indigo-50\\/50, [class*="bg-indigo-50"]');
                    parsed.push({
                      id: qId,
                      question: qEl ? qEl.innerHTML : ('Question ' + (idx + 1)),
                      opts: opts,
                      correct: correct,
                      explanation: expEl ? expEl.innerHTML : ''
                    });
                  });

                  var total = parsed.length;
                  var correctCnt = 0, wrongCnt = 0, skippedCnt = 0;
                  parsed.forEach(function(q) {
                    var ans = parseInt(chosen[q.id] || '0', 10);
                    if (!ans) skippedCnt++;
                    else if (ans === q.correct) correctCnt++;
                    else wrongCnt++;
                  });

                  var negMark = 0.25;
                  var score = Math.round((correctCnt - wrongCnt * negMark) * 100) / 100;
                  var mins = Math.floor(timeTaken / 60), secs = timeTaken % 60;

                  var reviewHtml = parsed.map(function(q) {
                    var ans = parseInt(chosen[q.id] || '0', 10);
                    var optsHtml = q.opts.map(function(o, i) {
                      var n = i + 1;
                      var cls = 'p-2 rounded-lg border mb-1.5 text-sm ';
                      if (n === q.correct) cls += 'bg-emerald-50 border-emerald-400 text-emerald-900 font-semibold';
                      else if (n === ans) cls += 'bg-rose-50 border-rose-400 text-rose-900 font-semibold';
                      else cls += 'bg-white border-slate-200 text-slate-700';
                      return '<div class="' + cls + '">' + o + '</div>';
                    }).join('');
                    var badge = !ans
                      ? '<span class="text-xs font-bold text-amber-700 bg-amber-100 px-2.5 py-1 rounded-full">Skipped</span>'
                      : (ans === q.correct
                          ? '<span class="text-xs font-bold text-emerald-700 bg-emerald-100 px-2.5 py-1 rounded-full">✓ Correct</span>'
                          : '<span class="text-xs font-bold text-rose-700 bg-rose-100 px-2.5 py-1 rounded-full">✕ Incorrect</span>');
                    var expBlock = q.explanation
                      ? '<div class="mt-3 p-3 bg-indigo-50 rounded-lg text-xs text-slate-700 border border-indigo-100">' + q.explanation + '</div>'
                      : '';
                    return '<div class="p-4 rounded-xl border border-slate-200 bg-slate-50 mb-4">' +
                      '<div class="font-semibold text-slate-900 mb-3 text-sm">' + q.question + '</div>' +
                      optsHtml +
                      '<div class="mt-2 pt-2 border-t border-slate-200 flex justify-between items-center text-xs">' +
                      '<span>Your Answer: <strong>' + (ans || 'N/A') + '</strong> · Correct: <strong>' + q.correct + '</strong></span>' + badge +
                      '</div>' + expBlock + '</div>';
                  }).join('');

                  var wrapper = form.closest('.bg-white') || document.body;
                  var floatTimer = document.getElementById('floatingDuration');
                  if (floatTimer) floatTimer.style.display = 'none';
                  wrapper.innerHTML =
                    '<div class="p-4">' +
                    '<div class="flex justify-between items-center border-b pb-4 mb-5">' +
                    '<div><h2 class="text-xl font-bold text-slate-900">Offline Retake Result</h2>' +
                    '<p class="text-xs text-slate-500 mt-1">Graded offline on your device</p></div>' +
                    '<button onclick="location.reload()" class="bg-indigo-600 text-white text-xs font-bold px-4 py-2 rounded-lg">Retake Again</button>' +
                    '</div>' +
                    '<div class="p-5 rounded-2xl mb-5 border bg-indigo-50 border-indigo-200">' +
                    '<div class="text-xs font-bold uppercase text-indigo-700">Final Score (-0.25 negative)</div>' +
                    '<div class="text-3xl font-extrabold text-indigo-900 mt-1">' + score + ' <span class="text-base font-normal text-slate-600">/ ' + total + '</span></div>' +
                    '</div>' +
                    '<div class="grid grid-cols-2 gap-3 mb-6 text-center">' +
                    '<div class="p-3 bg-emerald-50 rounded-xl border border-emerald-200"><div class="text-xs text-slate-600">Correct</div><div class="text-xl font-bold text-emerald-700">' + correctCnt + '</div></div>' +
                    '<div class="p-3 bg-rose-50 rounded-xl border border-rose-200"><div class="text-xs text-slate-600">Wrong</div><div class="text-xl font-bold text-rose-700">' + wrongCnt + '</div></div>' +
                    '<div class="p-3 bg-amber-50 rounded-xl border border-amber-200"><div class="text-xs text-slate-600">Skipped</div><div class="text-xl font-bold text-amber-700">' + skippedCnt + '</div></div>' +
                    '<div class="p-3 bg-slate-100 rounded-xl border border-slate-200"><div class="text-xs text-slate-600">Time</div><div class="text-xl font-bold text-slate-800">' + mins + 'm ' + secs + 's</div></div>' +
                    '</div>' +
                    '<h3 class="text-base font-bold text-slate-900 mb-3">Question Review</h3>' +
                    reviewHtml +
                    '</div>';
                  window.scrollTo(0, 0);
                }).catch(function() {
                  alert('Answer key for this archived exam is not cached yet. Open the exam Result once while online to cache it.');
                });
              }, true);
            })();
        """.trimIndent()
        view.evaluateJavascript(js, null)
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
