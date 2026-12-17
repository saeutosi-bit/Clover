using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;

namespace Klever
{
    sealed partial class Browser : Form
    {
        const string Origin = "https://ui.klever.invalid";
        const string Home = Origin + "/index.html";
        const string Policy = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; " +
                              "font-src 'self' data:; img-src 'self' data: blob:; frame-ancestors 'none'; " +
                              "form-action 'none'; base-uri 'none'";
        static readonly Regex ValidId = new Regex(@"^[a-zA-Z0-9._-]{1,100}$");
        readonly Panel backdrop = new Panel { Dock = DockStyle.Fill };
        readonly Panel viewport = new Panel { Visible = false, TabStop = false };
        readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = 100000 };
        readonly Dictionary<string, Tab> tabs = new Dictionary<string, Tab>();
        readonly bool diagnostic = Bootstrap.Preview || Bootstrap.Test;
        CoreWebView2Environment engine;
        CoreWebView2Controller shell;
        bool ready, exiting, strictTracking;
        string active = "";
        double zoom = 1;
        CoreWebView2 Ui { get { return shell.CoreWebView2; } }

        [DllImport("dwmapi.dll")]
        static extern int DwmSetWindowAttribute(IntPtr handle, int attribute, ref int value, int size);
        [DllImport("user32.dll")]
        static extern uint GetDpiForWindow(IntPtr handle);

        internal Browser()
        {
            AutoScaleMode = AutoScaleMode.None;
            BackColor = Color.FromArgb(21, 33, 32);
            Text = "Клевер";
            Icon = Icon.ExtractAssociatedIcon(Bootstrap.Exe.Location);
            StartPosition = FormStartPosition.Manual;
            var screen = Screen.FromPoint(Cursor.Position).WorkingArea;
            Bounds = screen;
            float scale = GetDpiForWindow(Handle) / 96f;
            MinimumSize = new Size((int)(450 * scale), (int)(360 * scale));
            Size = diagnostic ? SizeFromClientSize(new Size(1366, 850))
                              : new Size(Math.Min((int)(1460 * scale), (int)(screen.Width * .94)),
                                         Math.Min((int)(960 * scale), (int)(screen.Height * .94)));
            Location = new Point(screen.Left + Math.Max(0, (screen.Width - Width) / 2),
                                 screen.Top + Math.Max(0, (screen.Height - Height) / 2));
            Controls.Add(backdrop);
            Controls.Add(viewport);
            viewport.BringToFront();
            backdrop.Resize += delegate { if (shell != null && !exiting) shell.Bounds = ShellBounds(); };
            LocationChanged += delegate {
                if (exiting || shell == null) return;
                shell.NotifyParentWindowPositionChanged();
                Tab tab;
                if (tabs.TryGetValue(active, out tab) && tab.View != null)
                    tab.View.NotifyParentWindowPositionChanged();
            };
            Theme("#152120", true);
            Shown += Start;
        }

        Rectangle ShellBounds()
        {
            return diagnostic ? new Rectangle(0, 0, 1366, 850) : backdrop.ClientRectangle;
        }

        protected override void WndProc(ref Message m)
        {
            base.WndProc(ref m);
            if (m.Msg != 0x02E0 || m.LParam == IntPtr.Zero || diagnostic) return; // WM_DPICHANGED
            int scale = (int)(m.WParam.ToInt64() & 65535);
            MinimumSize = new Size(450 * scale / 96, 360 * scale / 96);
            var r = (Rectangle)Marshal.PtrToStructure(m.LParam, typeof(Rectangle));
            Bounds = Rectangle.FromLTRB(r.X, r.Y, r.Width, r.Height);
        }

        async void Start(object sender, EventArgs args)
        {
            try
            {
                if (diagnostic) StartDiagnostics();
                var options = new CoreWebView2EnvironmentOptions { Language = "ru-RU", EnableTrackingPrevention = true };
                engine = await CoreWebView2Environment.CreateAsync(null, Path.Combine(Bootstrap.Data, "Profile"), options);
                if (exiting) return;
                Bootstrap.Log("WebView2 " + engine.BrowserVersionString);
                shell = await Controller(backdrop, "Interface");
                if (exiting) { Release(shell); return; }
                shell.Bounds = ShellBounds();
                shell.DefaultBackgroundColor = BackColor;
                shell.AllowExternalDrop = false;
                shell.IsVisible = true;
                Ui.Settings.AreHostObjectsAllowed = false;
                Ui.Settings.AreDevToolsEnabled = false;
                Ui.Settings.AreBrowserAcceleratorKeysEnabled = false;
                Ui.Settings.AreDefaultContextMenusEnabled = false;
                Ui.Settings.IsZoomControlEnabled = false;
                Ui.Settings.IsPinchZoomEnabled = false;
                Ui.Settings.IsSwipeNavigationEnabled = false;
                Ui.Settings.IsStatusBarEnabled = false;
                Ui.Profile.IsGeneralAutofillEnabled = false;
                Ui.Profile.IsPasswordAutosaveEnabled = false;
                Ui.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All,
                                                   CoreWebView2WebResourceRequestSourceKinds.All);
                Ui.WebResourceRequested += LocalResource;
                Ui.NavigationStarting += delegate(object s, CoreWebView2NavigationStartingEventArgs a) {
                    if (a.Uri != Home || ready) a.Cancel = true;
                };
                Ui.FrameNavigationStarting += delegate(object s, CoreWebView2NavigationStartingEventArgs a) { a.Cancel = true; };
                Ui.NewWindowRequested += delegate(object s, CoreWebView2NewWindowRequestedEventArgs a) { a.Handled = true; };
                Ui.DownloadStarting += delegate(object s, CoreWebView2DownloadStartingEventArgs a) { a.Cancel = true; };
                Ui.LaunchingExternalUriScheme += delegate(object s, CoreWebView2LaunchingExternalUriSchemeEventArgs a) { a.Cancel = true; };
                Ui.PermissionRequested += delegate(object s, CoreWebView2PermissionRequestedEventArgs a) {
                    a.State = CoreWebView2PermissionState.Deny;
                };
                Ui.WebMessageReceived += Message;
                Ui.ProcessFailed += delegate(object s, CoreWebView2ProcessFailedEventArgs a) {
                    if (!exiting && (a.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited ||
                                     a.ProcessFailedKind == CoreWebView2ProcessFailedKind.BrowserProcessExited))
                        BeginInvoke(new Action(delegate { Fatal(new Exception("Процесс интерфейса остановлен. Повторно откройте «Клевер».")); }));
                };
                if (diagnostic) await InstallMonitor();
                Ui.Navigate(Home);
                shell.MoveFocus(CoreWebView2MoveFocusReason.Programmatic);
            }
            catch (Exception ex) { Fatal(ex); }
        }

        Task<CoreWebView2Controller> Controller(Panel parent, string profile)
        {
            var options = engine.CreateCoreWebView2ControllerOptions();
            options.ProfileName = profile;
            return engine.CreateCoreWebView2ControllerAsync(parent.Handle, options);
        }

        static string MediaType(string path)
        {
            switch (Path.GetExtension(path).ToLowerInvariant())
            {
                case ".html": return "text/html; charset=utf-8";
                case ".js": return "text/javascript; charset=utf-8";
                case ".css": return "text/css; charset=utf-8";
                case ".svg": return "image/svg+xml";
                case ".webp": return "image/webp";
                case ".png": return "image/png";
                case ".jpg": case ".jpeg": return "image/jpeg";
                case ".ico": return "image/x-icon";
                case ".woff": return "font/woff";
                case ".woff2": return "font/woff2";
                case ".ttf": return "font/ttf";
                case ".json": return "application/json";
                default: return "application/octet-stream";
            }
        }

        // All requests from the privileged renderer terminate here. Only
        // resources in the executable can participate in the shell origin.
        void LocalResource(object sender, CoreWebView2WebResourceRequestedEventArgs a)
        {
            var url = a.Request.Uri;
            if (url.StartsWith(Origin + "/", StringComparison.Ordinal) && a.Request.Method == "GET")
            {
                var path = Uri.UnescapeDataString(new Uri(url).AbsolutePath);
                var resource = Bootstrap.Exe.GetManifestResourceStream("ui" + path);
                if (resource != null)
                {
                    string headers = "Content-Type: " + MediaType(path) + "\r\nCache-Control: no-store" +
                                     "\r\nX-Content-Type-Options: nosniff\r\nContent-Security-Policy: " + Policy;
                    a.Response = engine.CreateWebResourceResponse(resource, 200, "OK", headers);
                    return;
                }
            }
            a.Response = engine.CreateWebResourceResponse(null, 404, "Not Found", "Cache-Control: no-store");
        }

        sealed class Command
        {
            public string type { get; set; }
            public string id { get; set; }
            public string url { get; set; }
            public string color { get; set; }
            public bool dark { get; set; }
            public bool strict { get; set; }
            public double x { get; set; }
            public double y { get; set; }
            public double w { get; set; }
            public double h { get; set; }
            public double scale { get; set; }
            public double zoom { get; set; }
            public string message { get; set; }
        }

        async void Message(object sender, CoreWebView2WebMessageReceivedEventArgs args)
        {
            if (exiting || args.Source != Home || Ui.Source != Home) return;
            try
            {
                var cmd = json.Deserialize<Command>(args.TryGetWebMessageAsString());
                if (cmd == null || string.IsNullOrEmpty(cmd.type)) return;
                if (diagnostic) Bootstrap.Log("UI " + cmd.type + " " + cmd.id);
                switch (cmd.type)
                {
                    case "ready":
                        if (ready) return;
                        ready = true;
                        if (diagnostic) await TestShell();
                        else if (WebUrl(Bootstrap.LaunchUrl)) Send(new { type = "new", url = Bootstrap.LaunchUrl });
                        break;
                    case "privacy":
                        strictTracking = cmd.strict;
                        foreach (var t in tabs.Values)
                            if (t.View != null) { ApplyTracking(t.Page); break; }
                        break;
                    case "theme": Theme(cmd.color, cmd.dark); break;
                    case "view": Place(cmd); break;
                    case "open":
                        if (cmd.id != null && ValidId.IsMatch(cmd.id)) await Open(cmd.id, cmd.url);
                        break;
                    case "close": if (cmd.id != null) Drop(cmd.id); break;
                    case "clear": await Clear(); break;
                    case "diagnostic":
                        if (diagnostic) Bootstrap.Log("JS " + cmd.message);
                        break;
                    default: Navigate(cmd); break;
                }
            }
            catch (Exception ex)
            {
                Bootstrap.Log("ERROR " + ex);
                Notice("Не удалось выполнить действие.");
            }
        }

        void Theme(string color, bool dark)
        {
            if (color == null || !Regex.IsMatch(color, "^#[a-fA-F0-9]{6}$")) return;
            BackColor = ColorTranslator.FromHtml(color);
            int mode = dark ? 1 : 0;
            int bg = ColorTranslator.ToWin32(BackColor);
            int fg = dark ? 0xFFFFFF : 0x121212;
            DwmSetWindowAttribute(Handle, 20, ref mode, 4);
            DwmSetWindowAttribute(Handle, 35, ref bg, 4);
            DwmSetWindowAttribute(Handle, 36, ref fg, 4);
        }

        void Send(object payload)
        {
            if (!ready || exiting || shell == null) return;
            try { Ui.PostWebMessageAsJson(json.Serialize(payload)); }
            catch (COMException) { }
            catch (InvalidOperationException) { }
        }

        void Notice(string text) { Send(new { type = "notice", message = text }); }

        void Fatal(Exception ex)
        {
            if (exiting) return;
            Bootstrap.Fail(ex);
            Close();
        }

        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            base.OnFormClosing(e);
            if (e.Cancel) return;
            exiting = true;
            if (watchdog != null) watchdog.Dispose();
            foreach (var t in tabs.Values) Release(t.View);
            tabs.Clear();
            Release(shell);
        }
    }
}
