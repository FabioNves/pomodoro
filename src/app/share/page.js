"use client";

// The installed web app's share target (site.webmanifest → share_target):
// Android's share sheet opens /share?title=&text=&url= and the link is saved
// as a notebook post, then Saved opens with the "Save to…" sheet. Files are not taken here (a
// file share target needs a service worker POST handler); the phone apps
// take files through the native share target (src/lib/platform.js).

import React, { Suspense, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import BrandLoader from "@/components/brand/BrandLoader";
import { notebookApi } from "@/lib/notebook/client";
import { sharedLinkPost } from "@/lib/notebook/share";
import { openSaveTo } from "@/lib/notebook/saveTo";

function SaveShare() {
  const params = useSearchParams();
  const router = useRouter();
  const [message, setMessage] = useState("");
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const link = sharedLinkPost({ title: params.get("title") || "", texts: [params.get("text") || ""], url: params.get("url") || "" });
    if (!localStorage.getItem("accessToken")) {
      setMessage("Sign in to PomoDRIVE first, then share again to save it to Posts.");
      return;
    }
    if (!link) {
      setMessage("There was no link to save. Share a post's link to keep it in Posts.");
      return;
    }
    // Saved at once; Saved opens with the "Save to…" sheet over it (title + playlists).
    notebookApi("/api/notebook/posts", { method: "POST", body: { ...link, fromShare: true } })
      .then(({ post }) => {
        router.replace("/notebook?view=saved");
        if (post) setTimeout(() => openSaveTo({ kind: "post", item: post }), 300);
      })
      .catch((error) => setMessage(error?.message || "Could not save it to Posts."));
  }, [params, router]);

  if (!message) return <BrandLoader screen />;
  return (
    <div className="flex-1 flex items-center justify-center p-6">
      <div className="max-w-sm text-center space-y-4 bg-surface border border-edge rounded-xl p-6 shadow-md">
        <p className="text-fg">{message}</p>
        <button type="button" onClick={() => router.replace("/")} className="px-4 py-2 rounded-lg bg-primary text-primary-fg">
          Open PomoDRIVE
        </button>
      </div>
    </div>
  );
}

export default function SharePage() {
  return (
    <Suspense fallback={<BrandLoader screen />}>
      <SaveShare />
    </Suspense>
  );
}
