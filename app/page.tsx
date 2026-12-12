import { Suspense } from "react";
import Dashboard from "@/components/Dashboard";

export default function Page() {
  return (
    <Suspense fallback={<div className="boot">booting sentry…</div>}>
      <Dashboard />
    </Suspense>
  );
}
