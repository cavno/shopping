"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { Home } from "@/components/Home";
import { ReportView } from "@/components/ReportView";
import { ResearchView } from "@/components/ResearchView";

function Router() {
  const params = useSearchParams();
  const research = params.get("r");
  const topic = params.get("topic");
  if (research) return <ResearchView id={Number(research)} />;
  return topic ? <ReportView topicId={Number(topic)} /> : <Home />;
}

export default function Page() {
  return (
    <Suspense fallback={null}>
      <Router />
    </Suspense>
  );
}
