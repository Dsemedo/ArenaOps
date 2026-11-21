"use client";

import type { ReactNode } from "react";
import { OwnerOnboarding } from "./owner-onboarding";
import { ManagerOnboarding } from "./manager-onboarding";

export function AdminOnboardingGate({
  needsOnboarding,
  role,
  slug,
  venueName,
  userName,
  setup,
  children,
}: {
  needsOnboarding: boolean;
  role: "owner" | "manager" | null;
  slug: string;
  venueName: string;
  userName: string;
  setup: {
    hasPricedFields: boolean;
    hasPhone: boolean;
    fieldsCount: number;
  };
  children: ReactNode;
}) {
  if (!needsOnboarding || !role) return <>{children}</>;

  if (role === "owner") {
    return (
      <OwnerOnboarding slug={slug} venueName={venueName} userName={userName} setup={setup} />
    );
  }

  return <ManagerOnboarding slug={slug} venueName={venueName} userName={userName} />;
}
