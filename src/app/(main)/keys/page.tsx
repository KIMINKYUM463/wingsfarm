import type { Metadata } from "next";
import { ApiKeys } from "@/components/ApiKeys";

export const metadata: Metadata = { title: "내 API 키" };

export default function KeysPage() {
  return <ApiKeys />;
}
