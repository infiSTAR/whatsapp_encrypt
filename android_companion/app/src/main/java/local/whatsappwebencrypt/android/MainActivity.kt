package local.whatsappwebencrypt.android

import android.annotation.SuppressLint
import android.app.Activity
import android.graphics.Bitmap
import android.os.Build
import android.os.Bundle
import android.view.ViewGroup
import android.view.WindowInsets
import android.widget.FrameLayout
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient

class MainActivity : Activity() {
    private lateinit var webView: WebView
    private lateinit var contentScript: String

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        contentScript = assets.open("content.js").bufferedReader().use { it.readText() }

        webView = WebView(this).apply {
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )

            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.databaseEnabled = true
            settings.mediaPlaybackRequiresUserGesture = false
            settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            settings.loadWithOverviewMode = true
            settings.useWideViewPort = true
            settings.builtInZoomControls = true
            settings.displayZoomControls = false
            settings.setSupportZoom(true)
            settings.userAgentString = DESKTOP_USER_AGENT

            webChromeClient = WebChromeClient()
            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                    val url = request.url.toString()
                    return if (url.startsWith(WHATSAPP_WEB_URL)) {
                        false
                    } else {
                        view.loadUrl(WHATSAPP_WEB_URL)
                        true
                    }
                }

                override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) {
                    super.onPageStarted(view, url, favicon)
                    if (url.startsWith(WHATSAPP_WEB_URL)) injectContentScript(view)
                }

                override fun onPageFinished(view: WebView, url: String) {
                    super.onPageFinished(view, url)
                    if (url.startsWith(WHATSAPP_WEB_URL)) injectContentScript(view)
                }
            }
        }

        val container = FrameLayout(this)
        container.addView(webView)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            window.setDecorFitsSystemWindows(false)
            container.setOnApplyWindowInsetsListener { view, insets ->
                val safe = insets.getInsets(
                    WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout() or WindowInsets.Type.ime()
                )
                view.setPadding(safe.left, safe.top, safe.right, safe.bottom)
                insets
            }
        }
        setContentView(container)

        if (savedInstanceState == null) {
            webView.loadUrl(WHATSAPP_WEB_URL)
        } else {
            webView.restoreState(savedInstanceState)
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        webView.saveState(outState)
        super.onSaveInstanceState(outState)
    }

    override fun onBackPressed() {
        if (webView.canGoBack()) {
            webView.goBack()
        } else {
            super.onBackPressed()
        }
    }

    private fun injectContentScript(view: WebView) {
        view.evaluateJavascript(ANDROID_VIEWPORT_SCRIPT, null)
        view.evaluateJavascript(contentScript, null)
    }

    companion object {
        private const val WHATSAPP_WEB_URL = "https://web.whatsapp.com/"
        private const val ANDROID_VIEWPORT_SCRIPT = """
            (() => {
              if (!document.head) return;
              const viewport = document.querySelector('meta[name="viewport"]') || document.createElement('meta');
              viewport.name = 'viewport';
              viewport.content = 'width=980, minimum-scale=0.25, maximum-scale=3, user-scalable=yes';
              if (!viewport.parentElement) document.head.appendChild(viewport);
              const id = 'wwe-android-viewport-style';
              if (document.getElementById(id)) return;
              const style = document.createElement('style');
              style.id = id;
              style.textContent = `
                body { overscroll-behavior: contain; }
                html #wwe-chat-toggle {
                  box-sizing: border-box;
                  max-width: 38%;
                  min-width: 0;
                  font-size: 20px;
                  line-height: 1.2;
                  gap: 8px 12px;
                }
                html #wwe-chat-toggle label { min-height: 44px; }
                html #wwe-chat-toggle input[type="checkbox"] { width: 24px; height: 24px; }
                html #wwe-chat-toggle input[type="password"] {
                  box-sizing: border-box;
                  min-width: 0;
                  width: 100%;
                  min-height: 44px;
                  font-size: 20px;
                }
              `;
              document.documentElement.appendChild(style);
            })();
        """
        private const val DESKTOP_USER_AGENT =
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
                "(KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
    }
}
