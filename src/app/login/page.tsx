import { AuthForm } from "@/components/AuthForm";
import { ClearPageCache } from "@/components/ClearPageCache";

export default function LoginPage() {
  return (
    <>
      <ClearPageCache />
      <AuthForm mode="login" />
    </>
  );
}
