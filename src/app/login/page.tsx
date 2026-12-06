import { inviteDestination } from "@/lib/inviteDestination";
import { AuthForm } from "@/components/AuthForm";
import { ClearPageCache } from "@/components/ClearPageCache";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ callbackUrl?: string | string[] }> }) {
  const destination = inviteDestination((await searchParams).callbackUrl);
  return (
    <>
      <ClearPageCache />
      <AuthForm destination={destination} mode="login" />
    </>
  );
}
