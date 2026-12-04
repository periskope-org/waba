import { LegacyPage } from "@/components/legacy/legacy-page";
import { loginLinkPage } from "@/lib/site/login";

export const dynamic = "force-dynamic";
export const metadata = { referrer: "no-referrer" as const };

export default async function LoginLink({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <LegacyPage doc={loginLinkPage(token.slice(0, 200))} />;
}
