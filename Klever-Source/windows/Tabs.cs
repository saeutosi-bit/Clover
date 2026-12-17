using System;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;

namespace Klever
{
    sealed partial class Browser
    {
        sealed class Tab
        {
            public string Id, Url, Title = "";
            public ulong Navigation;
            public bool Busy, Stopped, Failed;
            public int Progress;
            public CoreWebView2Controller View;
            public CoreWebView2 Page { get { return View.CoreWebView2; } }
        }

        static bool WebUrl(string url)
        {
            Uri u;
            return !string.IsNullOrEmpty(url) && url.Length <= 32768 &&
                Uri.TryCreate(url, UriKind.Absolute, out u) &&
                (u.Scheme == "https" || u.Scheme == "http") &&
                !string.IsNullOrEmpty(u.Host) && string.IsNullOrEmpty(u.UserInfo) &&
                !u.Host.Equals("ui.klever.invalid", StringComparison.OrdinalIgnoreCase);
        }

        static string Title(string value)
        {
            if (string.IsNullOrWhiteSpace(value)) return "";
            string clean = Regex.Replace(value, @"[\p{Cc}\p{Cf}]", " ").Trim();
            return clean.Substring(0, Math.Min(400, clean.Length));
        }

        bool Live(Tab tab)
        {
            Tab current;
            return !exiting && tabs.TryGetValue(tab.Id, out current) && current == tab;
        }

        void State(Tab tab)
        {
            if (!Live(tab) || tab.Failed || !WebUrl(tab.Url)) return;
            // Until commit the old renderer may still be visible. Never attach a
            // redirect destination to content controlled by the previous origin.
            string source = tab.Page.Source;
            string shown = tab.Busy && WebUrl(source) ? source : tab.Url;
            Send(new {
                type = "state", id = tab.Id, url = shown, title = tab.Title, busy = tab.Busy,
                back = tab.Page.CanGoBack, forward = tab.Page.CanGoForward, progress = tab.Progress
            });
        }

        void Error(string id, string message)
        {
            Bootstrap.Log("Page error " + message);
            Tab tab;
            string url = null;
            if (tabs.TryGetValue(id, out tab))
            {
                url = tab.Url;
                tab.Busy = false;
                tab.Failed = true;
            }
            Send(new { type = "error", id = id, url = url, message = message });
        }

        void Conceal()
        {
            bool returnFocus = viewport.ContainsFocus;
            viewport.Hide();
            if (returnFocus && !exiting) shell.MoveFocus(CoreWebView2MoveFocusReason.Programmatic);
        }

        static void Release(CoreWebView2Controller view)
        {
            if (view == null) return;
            try { view.Close(); }
            catch (COMException) { }
            catch (InvalidOperationException) { }
        }

        void Drop(string id)
        {
            Tab tab;
            if (active == id) { active = ""; Conceal(); }
            if (!tabs.TryGetValue(id, out tab)) return;
            tabs.Remove(id);
            Release(tab.View);
        }

        static int Physical(double coord, double scale)
        {
            return (int)Math.Round(Math.Min(50000, Math.Max(0, coord * scale)));
        }

        void Place(Command command)
        {
            var scale = Math.Max(.25, Math.Min(8, command.scale));
            int x = Physical(command.x, scale), y = Physical(command.y, scale);
            int w = Physical(command.x + command.w, scale) - x, h = Physical(command.y + command.h, scale) - y;
            var id = (w > 0 && h > 0) ? (command.id ?? "") : "";
            Tab tab;
            if (id.Length == 0) Conceal();
            if (active != id && tabs.TryGetValue(active, out tab) && tab.View != null)
                tab.View.IsVisible = false;
            active = id;
            zoom = command.zoom <= 0 ? 1 : Math.Max(.25, Math.Min(5, command.zoom / 100));
            if (id.Length != 0) viewport.Bounds = new Rectangle(x, y, w, h);
            if (tabs.TryGetValue(id, out tab) && tab.View != null) Reveal(tab);
            else if (viewport.Visible) Conceal();
        }

        void Reveal(Tab tab)
        {
            if (tab.Id != active) return;
            viewport.Show();
            tab.View.Bounds = viewport.ClientRectangle;
            if (Math.Abs(tab.View.ZoomFactor - zoom) > .0001) tab.View.ZoomFactor = zoom;
            tab.View.IsVisible = true;
            tab.View.NotifyParentWindowPositionChanged();
        }

        // All website tabs use the same WebView2 Internet profile.
        void ApplyTracking(CoreWebView2 page)
        {
            page.Profile.PreferredTrackingPreventionLevel = strictTracking
                ? CoreWebView2TrackingPreventionLevel.Strict
                : CoreWebView2TrackingPreventionLevel.Balanced;
        }

        async Task Open(string id, string url)
        {
            if (!WebUrl(url)) { Error(id, "Укажите адрес сайта с http или https."); return; }
            Tab tab;
            if (tabs.TryGetValue(id, out tab))
            {
                tab.Url = url;
                tab.Stopped = false;
                if (tab.View != null) tab.Page.Navigate(url);
                return;
            }
            tab = new Tab { Id = id, Url = url };
            tabs.Add(id, tab);
            try
            {
                var view = await Controller(viewport, "Internet");
                if (!Live(tab)) { Release(view); return; }
                tab.View = view;
                view.IsVisible = false;
                view.AllowExternalDrop = false;
                view.AcceleratorKeyPressed += Shortcut;
                var page = tab.Page;
                page.Settings.AreHostObjectsAllowed = false;
                page.Settings.IsWebMessageEnabled = false;
                page.Settings.IsBuiltInErrorPageEnabled = false;
                page.Settings.IsReputationCheckingRequired = true;
                ApplyTracking(page);
                page.Profile.IsGeneralAutofillEnabled = false;
                page.Profile.IsPasswordAutosaveEnabled = false;
                Bind(tab);
                Reveal(tab);
                if (!tab.Stopped) page.Navigate(tab.Url);
                else State(tab);
            }
            catch (Exception ex)
            {
                if (!Live(tab)) return;
                Drop(id);
                Bootstrap.Log("Open " + ex);
                Error(id, "Не удалось создать вкладку.");
            }
        }

        void Bind(Tab tab)
        {
            var page = tab.Page;
            page.LaunchingExternalUriScheme += delegate(object s, CoreWebView2LaunchingExternalUriSchemeEventArgs a) {
                a.Cancel = true;
            };
            page.ServerCertificateErrorDetected += delegate(object s, CoreWebView2ServerCertificateErrorDetectedEventArgs a) {
                a.Action = CoreWebView2ServerCertificateErrorAction.Cancel;
            };
            page.NewWindowRequested += delegate(object s, CoreWebView2NewWindowRequestedEventArgs a) {
                a.Handled = true;
                if (!Live(tab) || tab.Id != active) return;
                if (a.IsUserInitiated && WebUrl(a.Uri)) Send(new { type = "new", url = a.Uri });
                else Notice("Всплывающее окно заблокировано.");
            };
            page.PermissionRequested += delegate(object s, CoreWebView2PermissionRequestedEventArgs a) {
                // Prompt using the browser's own dialog only for an intentional
                // request on a visible HTTPS site. No persistent grants.
                a.SavesInProfile = false;
                bool prompt = a.PermissionKind == CoreWebView2PermissionKind.Camera ||
                              a.PermissionKind == CoreWebView2PermissionKind.Microphone ||
                              a.PermissionKind == CoreWebView2PermissionKind.Geolocation ||
                              a.PermissionKind == CoreWebView2PermissionKind.ClipboardRead ||
                              a.PermissionKind == CoreWebView2PermissionKind.Autoplay;
                if (!prompt || !Live(tab) || tab.Id != active || !a.IsUserInitiated || !WebUrl(a.Uri) ||
                    !a.Uri.StartsWith("https://", StringComparison.OrdinalIgnoreCase)) a.State = CoreWebView2PermissionState.Deny;
            };
            page.DownloadStarting += delegate(object s, CoreWebView2DownloadStartingEventArgs a) {
                // Keep WebView2's security checks and built-in download dialog.
                if (!Live(tab) || tab.Id != active) { a.Cancel = true; return; }
                Notice("Загрузка началась. Нажмите Ctrl+J, чтобы открыть список.");
            };
            page.NavigationStarting += delegate(object s, CoreWebView2NavigationStartingEventArgs a) {
                if (!Live(tab) || !WebUrl(a.Uri))
                {
                    a.Cancel = true;
                    if (Live(tab)) Notice("Поддерживаются только адреса HTTP и HTTPS.");
                    return;
                }
                tab.Navigation = a.NavigationId;
                tab.Url = a.Uri;
                tab.Title = "";
                tab.Progress = 12;
                tab.Busy = true;
                tab.Stopped = false;
                tab.Failed = false;
                State(tab);
            };
            page.ContentLoading += delegate(object s, CoreWebView2ContentLoadingEventArgs a) {
                if (!Live(tab) || tab.Navigation != a.NavigationId || a.IsErrorPage) return;
                tab.Progress = 48;
                State(tab);
            };
            page.DOMContentLoaded += delegate(object s, CoreWebView2DOMContentLoadedEventArgs a) {
                if (!Live(tab) || tab.Navigation != a.NavigationId || !tab.Busy) return;
                tab.Progress = 85;
                State(tab);
            };
            page.SourceChanged += delegate {
                if (!Live(tab) || !WebUrl(page.Source)) return;
                tab.Url = page.Source;
                State(tab);
            };
            page.DocumentTitleChanged += delegate {
                if (!Live(tab) || page.Source != tab.Url) return;
                tab.Title = Title(page.DocumentTitle);
                State(tab);
            };
            page.HistoryChanged += delegate { State(tab); };
            page.NavigationCompleted += delegate(object s, CoreWebView2NavigationCompletedEventArgs a) {
                if (!Live(tab) || tab.Navigation != a.NavigationId) return;
                tab.Busy = false;
                tab.Progress = 100;
                // HTTP error documents are still useful web pages. Only replace
                // the view on transport failures without an HTTP response.
                if (!a.IsSuccess && a.HttpStatusCode == 0 && !tab.Stopped &&
                    a.WebErrorStatus != CoreWebView2WebErrorStatus.OperationCanceled)
                {
                    Error(tab.Id, FailureText(a.WebErrorStatus));
                    if (Bootstrap.Test) EndTest("Ошибка запроса " + a.WebErrorStatus);
                    return;
                }
                if (WebUrl(page.Source))
                {
                    tab.Url = page.Source;
                    tab.Title = Title(page.DocumentTitle);
                }
                State(tab);
                if (Bootstrap.Test && a.IsSuccess) CheckRemote(tab, a.HttpStatusCode);
            };
            page.ProcessFailed += delegate(object s, CoreWebView2ProcessFailedEventArgs a) {
                if (!Live(tab) || a.ProcessFailedKind != CoreWebView2ProcessFailedKind.RenderProcessExited) return;
                Error(tab.Id, "Процесс страницы остановлен. Повторите загрузку.");
            };
        }

        static string FailureText(CoreWebView2WebErrorStatus error)
        {
            switch (error)
            {
                case CoreWebView2WebErrorStatus.CertificateRevoked:
                case CoreWebView2WebErrorStatus.CertificateCommonNameIsIncorrect:
                case CoreWebView2WebErrorStatus.CertificateExpired:
                case CoreWebView2WebErrorStatus.ClientCertificateContainsErrors:
                case CoreWebView2WebErrorStatus.CertificateIsInvalid:
                    return "Не удалось проверить сертификат сайта. Соединение заблокировано.";
                case CoreWebView2WebErrorStatus.HostNameNotResolved:
                    return "Адрес сайта не найден. Проверьте написание адреса и подключение к интернету.";
                case CoreWebView2WebErrorStatus.Timeout:
                    return "Сайт слишком долго не отвечает.";
                case CoreWebView2WebErrorStatus.RedirectFailed:
                    return "На сайте слишком много перенаправлений.";
                default: return "Сайт не отвечает. Проверьте подключение к интернету и попробуйте снова.";
            }
        }

        void Navigate(Command command)
        {
            Tab tab;
            if (command.id == null || !tabs.TryGetValue(command.id, out tab)) return;
            if (command.type == "stop") tab.Stopped = true;
            if (tab.View == null) return;
            var page = tab.Page;
            switch (command.type)
            {
                case "back": if (page.CanGoBack) { tab.Failed = false; page.GoBack(); } break;
                case "forward": if (page.CanGoForward) { tab.Failed = false; page.GoForward(); } break;
                case "reload":
                    if (page.Source != tab.Url) page.Navigate(tab.Url);
                    else page.Reload();
                    break;
                case "stop": page.Stop(); break;
                case "downloads": page.OpenDefaultDownloadDialog(); break;
            }
        }

        async Task Clear()
        {
            var view = await Controller(viewport, "Internet");
            try
            {
                view.IsVisible = false;
                await view.CoreWebView2.Profile.ClearBrowsingDataAsync(CoreWebView2BrowsingDataKinds.Cookies |
                                                                     CoreWebView2BrowsingDataKinds.DiskCache);
                Notice("Файлы cookie и кеш сайтов удалены.");
            }
            finally { Release(view); }
        }

        void Shortcut(object sender, CoreWebView2AcceleratorKeyPressedEventArgs e)
        {
            if (exiting || (e.KeyEventKind != CoreWebView2KeyEventKind.KeyDown &&
                            e.KeyEventKind != CoreWebView2KeyEventKind.SystemKeyDown)) return;
            string key = null;
            switch ((Keys)e.VirtualKey | ModifierKeys)
            {
                case Keys.Control | Keys.T: key = "new"; break;
                case Keys.Control | Keys.W: case Keys.Control | Keys.F4: key = "close"; break;
                case Keys.Control | Keys.Shift | Keys.T: key = "reopen"; break;
                case Keys.Control | Keys.L: case Keys.Alt | Keys.D: case Keys.F6: key = "address"; break;
                case Keys.Control | Keys.R: case Keys.F5: key = "reload"; break;
                case Keys.Control | Keys.D: key = "bookmark"; break;
                case Keys.Control | Keys.H: key = "history"; break;
                case Keys.Control | Keys.Shift | Keys.B: key = "bookmarks"; break;
                case Keys.Control | Keys.Oemcomma: key = "settings"; break;
                case Keys.Alt | Keys.Left: case Keys.BrowserBack: key = "back"; break;
                case Keys.Alt | Keys.Right: case Keys.BrowserForward: key = "forward"; break;
                case Keys.Alt | Keys.Home: case Keys.BrowserHome: key = "home"; break;
                case Keys.Control | Keys.Tab: case Keys.Control | Keys.PageDown: key = "next"; break;
                case Keys.Control | Keys.Shift | Keys.Tab: case Keys.Control | Keys.PageUp: key = "prev"; break;
                case Keys.Control | Keys.Oemplus: case Keys.Control | Keys.Shift | Keys.Oemplus:
                case Keys.Control | Keys.Add: key = "plus"; break;
                case Keys.Control | Keys.OemMinus: case Keys.Control | Keys.Subtract: key = "minus"; break;
                case Keys.Control | Keys.D0: case Keys.Control | Keys.NumPad0: key = "reset"; break;
                case Keys.Control | Keys.J: key = "downloads"; break;
                case Keys.Escape:
                    Tab loading;
                    if (tabs.TryGetValue(active, out loading) && loading.Busy) key = "stop";
                    break;
            }
            if (key == null) return;
            e.Handled = true;
            if (e.PhysicalKeyStatus.WasKeyDown != 0 && key != "plus" && key != "minus") return;
            // Return from WebView2's synchronous key event before invoking COM.
            BeginInvoke(new Action(delegate {
                if (exiting || shell == null) return;
                try
                {
                    if (key == "downloads") { Navigate(new Command { id = active, type = key }); return; }
                    if (key == "address" || key == "history" || key == "bookmarks" || key == "settings" ||
                        key == "new" || key == "home") shell.MoveFocus(CoreWebView2MoveFocusReason.Programmatic);
                    Send(new { type = "key", key = key });
                }
                catch (COMException) { }
            }));
        }
    }
}
