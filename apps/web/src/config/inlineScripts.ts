/*
 * The only inline scripts QEEP writes itself. The app's Content-Security-Policy allows them by hash (proxy.ts), so they
 * must stay constant strings.
 */

/*
 * Runs before first paint, as in the prototype: the `js` class enables the motion styles, a 9-second
 * failsafe always reveals the page, and data-route lets /demo/<view> paint the app shell straight away.
 */
export const BOOT_SCRIPT =
  "document.documentElement.className+=' js';" +
  "setTimeout(function(){document.documentElement.classList.add('booted','boot-failsafe')},9000);" +
  "document.documentElement.dataset.route=/^\\/demo(\\/|$)/.test(location.pathname)||/^#app(\\/|$)/.test(location.hash)?'app':'site';" +
  // Launch screen of the installed live app, once per launch (components/live/Splash.tsx).
  "try{if((matchMedia('(display-mode: standalone)').matches||navigator.standalone)&&/^\\/app(\\/|$)/.test(location.pathname)&&!sessionStorage.getItem('qeep:launched')){" +
  "sessionStorage.setItem('qeep:launched','1');document.documentElement.dataset.splash='on'}}catch(e){}";

/* The system status bar takes the launch screen's color; Splash.tsx restores it. */
export const LAUNCH_BAR = "if(document.documentElement.dataset.splash)document.querySelectorAll('meta[name=theme-color]').forEach(function(m){m.content='#101D32'})";
