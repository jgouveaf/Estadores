import { redirect } from "next/navigation";

export const instant = false;

export default function CopaDePrataPage() {
  redirect("/competicoes/copa-da-federacao");
}
