import { readFileSync } from "node:fs";
import path from "node:path";
import { PolicyLanguageNote } from "@/features/core/components/PolicyLanguageNote";
import { PolicyText } from "@/features/core/components/PolicyText";
import { parsePolicy } from "@/features/core/lib/policy";

// Public, no sign-in: people read it before they agree. Built once from the file in the repo, so
// the deployed app needs no access to docs/.
export const dynamic = "force-static";

export default function PrivacyPage() {
  const file = path.join(process.cwd(), "..", "..", "docs", "privacy-policy.md");
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <PolicyLanguageNote />
      <PolicyText policy={parsePolicy(readFileSync(file, "utf8"))} />
    </div>
  );
}
