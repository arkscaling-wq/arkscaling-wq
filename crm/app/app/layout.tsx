import { logout } from "@/app/login/actions";
import { leaveBusiness } from "@/app/agency/actions";
import { RailLinks, Tabs } from "@/components/nav";
import { requireBusiness } from "@/lib/auth";
import { navFor } from "@/lib/nav";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { s, biz } = await requireBusiness();
  const items = await navFor(biz);
  return (
    <div className="shell">
      <nav className="rail" aria-label="Main">
        <div className="biz">{biz.name}</div>
        <RailLinks items={items} />
        <div className="foot">
          {s.user.role === "agency" && <form action={leaveBusiness}><button>All clients</button></form>}
          <form action={logout}><button>Sign out</button></form>
        </div>
      </nav>
      <main>{children}</main>
      <Tabs items={[...items.slice(0, 4), { href: "/app/more", label: "More" }]} />
    </div>
  );
}
