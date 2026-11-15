import { redirect } from "next/navigation";

/** La raíz lleva al panel; sin sesión, el proxy redirige a /ingresar. */
export default function Home() {
  redirect("/panel");
}
