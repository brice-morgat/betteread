import { AuthForm } from "@/components/AuthForm";
import { ClearPageCache } from "@/components/ClearPageCache";
import { registrationMode } from "@/lib/invite";

// INVITE_CODE est lu à chaque requête, pas figé au moment du build.
export const dynamic = "force-dynamic";

export default function RegisterPage() {
  return (
    <>
      <ClearPageCache />
      <AuthForm mode="register" registration={registrationMode()} />
    </>
  );
}
