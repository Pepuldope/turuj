"use client";

import { useSearchParams } from "next/navigation";
import { ParkFirst } from "@/components/ParkFirst";

export function ParkFirstPage() {
  const slug = useSearchParams().get("t");
  if (!slug) return <p className="p-6">Chýba výlet.</p>;
  return <ParkFirst key={slug} slug={slug} />;
}
