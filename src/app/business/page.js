"use client";

// The Business pages are retired: older links open Operations → Areas.

import React, { Suspense, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import BrandLoader from "@/components/brand/BrandLoader";

function BusinessRedirect() {
  const router = useRouter();
  const searchParams = useSearchParams();

  useEffect(() => {
    router.replace("/operations?section=areas");
  }, [router, searchParams]);

  return <BrandLoader screen />;
}

export default function BusinessPage() {
  return (
    <Suspense fallback={<BrandLoader screen />}>
      <BusinessRedirect />
    </Suspense>
  );
}
