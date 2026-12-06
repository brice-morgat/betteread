import { inviteDestination } from "@/lib/inviteDestination";
import { AuthForm } from "@/components/AuthForm";
import { ClearPageCache } from "@/components/ClearPageCache";
import { registrationMode } from "@/lib/invite";

// INVITE_CODE est lu à chaque requête, pas figé au moment du build.
export const dynamic = "force-dynamic";

export default async function RegisterPage({ searchParams }: { searchParams: Promise<{ callbackUrl?: string | string[] }> }) {
  const destination = inviteDestination((await searchParams).callbackUrl);
  return (
    <>
      <ClearPageCache />
      <AuthForm destination={destination} mode="register" registration={registrationMode()} />
    </>
  );
}
