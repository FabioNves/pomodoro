"use client";

// Mounted once in the root layout. Connects the shared UI to the app shells:
// routes API calls to the server, completes sign-in from pomodrive://auth
// deep links and saves what other apps share to PomoDRIVE (the phone's share
// sheet) as notebook posts. Does nothing on the website.

import React, { useEffect } from "react";
import toast from "react-hot-toast";
import { installNativeBridge, isNative, onDeepLink, onShareReceived, readSharedFile } from "@/lib/platform";
import { saveShare } from "@/lib/notebook/shareSave";
import { parseAuthDeepLink, signInWithHandoffCode } from "@/lib/auth";

// Runs at module load, before any page effect can call fetch.
installNativeBridge();

// A launch URL is reported again after a reload; every link is handled once.
const HANDLED_KEY = "pomodrive:handledDeepLink";

export default function NativeBridge() {
  useEffect(() => {
    if (!isNative()) return undefined;

    return onDeepLink(async (url) => {
      const auth = parseAuthDeepLink(url);
      if (!auth) return;
      if (sessionStorage.getItem(HANDLED_KEY) === url) return;
      sessionStorage.setItem(HANDLED_KEY, url);

      try {
        await signInWithHandoffCode(auth.code);
        // The home page forwards signed-in users to the dashboard.
        window.location.assign("/");
      } catch (error) {
        console.error("Native sign-in failed:", error);
        toast.error("Sign-in failed. Please try again.");
      }
    });
  }, []);

  useEffect(() => {
    if (!isNative()) return undefined;
    return onShareReceived(async (share) => {
      if (!localStorage.getItem("accessToken")) {
        toast.error("Sign in to PomoDRIVE, then share again to save it.");
        return;
      }
      const id = toast.loading("Saving to Posts…");
      try {
        const files = await Promise.all((share.files || []).map(readSharedFile));
        const { files: count, skipped } = await saveShare({ title: share.title, texts: share.texts, files });
        toast.success(
          (t) => (
            <span className="flex items-center gap-3">
              <span>{count > 1 ? `Saved to Posts with ${count} files` : "Saved to Posts"}{skipped ? ` (${skipped} skipped)` : ""}</span>
              <button
                type="button"
                className="text-primary font-semibold"
                onClick={() => {
                  toast.dismiss(t.id);
                  window.location.assign("/notebook?view=posts");
                }}
              >
                Open
              </button>
            </span>
          ),
          { id, duration: 5000 },
        );
      } catch (error) {
        console.error("Saving a share failed:", error);
        toast.error(error?.message || "Could not save it to Posts.", { id });
      }
    });
  }, []);

  return null;
}
