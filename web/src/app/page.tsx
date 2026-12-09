"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { Home } from "@/components/Home";
import { ReportView } from "@/components/ReportView";

function Router() {
  const params = useSearchParams();
  const topic = params.get("topic");
  return topic ? <ReportView topicId={Number(topic)} /> : <Home />;
}

export default function Page() {
  return (
    <Suspense fallback={null}>
      <Router />
    </Suspense>
  );
}
