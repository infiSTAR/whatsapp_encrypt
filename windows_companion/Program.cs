using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace WhatsAppWebEncrypt.Desktop;

internal static class Program
{
    [STAThread]
    private static void Main()
    {
        ApplicationConfiguration.Initialize();
        Application.Run(new MainForm());
    }
}

internal sealed class MainForm : Form
{
    private const string WhatsAppWebUrl = "https://web.whatsapp.com/";

    private readonly WebView2 webView = new()
    {
        Dock = DockStyle.Fill
    };

    public MainForm()
    {
        Text = "WhatsApp Web Encrypt";
        Width = 1280;
        Height = 900;
        MinimumSize = new Size(900, 650);

        Controls.Add(webView);
        Load += async (_, _) => await InitializeWebViewAsync();
    }

    private async Task InitializeWebViewAsync()
    {
        var userDataFolder = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "WhatsAppWebEncrypt",
            "WebView2");

        var environment = await CoreWebView2Environment.CreateAsync(userDataFolder: userDataFolder);
        await webView.EnsureCoreWebView2Async(environment);

        var scriptPath = Path.Combine(AppContext.BaseDirectory, "content.js");
        var contentScript = await File.ReadAllTextAsync(scriptPath);

        await webView.CoreWebView2.AddScriptToExecuteOnDocumentCreatedAsync(contentScript);
        webView.CoreWebView2.NavigationStarting += (_, args) =>
        {
            if (!args.Uri.StartsWith(WhatsAppWebUrl, StringComparison.OrdinalIgnoreCase))
            {
                args.Cancel = true;
                webView.CoreWebView2.Navigate(WhatsAppWebUrl);
            }
        };

        webView.CoreWebView2.Settings.AreDevToolsEnabled = true;
        webView.CoreWebView2.Settings.IsStatusBarEnabled = false;
        webView.CoreWebView2.Navigate(WhatsAppWebUrl);
    }
}
