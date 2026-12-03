import { Suspense } from "react";
import { LoginForm } from "./LoginForm";

// The form reads ?next= and ?error=, so it renders on the client inside Suspense.
export default function LoginPage() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center px-4 py-12">
      <Suspense>
        <LoginForm />
      </Suspense>
    </main>
  );
}
