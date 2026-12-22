import { Form, Submit } from "@/components/form";
import { APP_NAME } from "@/lib/util";
import { login } from "./actions";
export const metadata = { title: "Sign in" };
export default function Login() {
  return <div className="pub" style={{ maxWidth: 400, paddingTop: "14vh" }}>
    <h1 style={{ marginBottom: 20 }}>Sign in to {APP_NAME}</h1>
    <Form action={login} className="stack">
      <label className="f">Email<input name="email" type="email" autoComplete="username" required /></label>
      <label className="f">Password<input name="password" type="password" autoComplete="current-password" required /></label>
      <Submit>Sign in</Submit>
    </Form>
  </div>;
}
