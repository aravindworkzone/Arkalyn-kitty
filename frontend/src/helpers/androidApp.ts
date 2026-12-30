/** The Google Play package name. Must match the packaged app, and can never change after release. */
export const ANDROID_PACKAGE = "com.arkalyn.kitty";

const KEY = "app:android";

const detect = (): boolean => {
  try {
    if (sessionStorage.getItem(KEY) === "1") return true;
    // The packaged app starts at `/?app=android`; a link opened straight into
    // it carries the package as the referrer instead.
    const opened =
      new URLSearchParams(window.location.search).get("app") === "android" ||
      document.referrer.startsWith(`android-app://${ANDROID_PACKAGE}`);
    // sessionStorage, not localStorage: the packaged app shares storage with
    // Chrome, and the ordinary website must keep selling plans.
    if (opened) sessionStorage.setItem(KEY, "1");
    return opened;
  } catch {
    return false;
  }
};

/**
 * True inside the Google Play app. Plans are sold through Razorpay, which Google
 * Play does not allow for digital goods, so every way to buy is hidden there.
 * Resolved once at load, before the router can drop the query string.
 */
export const isAndroidApp = detect();
