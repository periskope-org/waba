import { AddNumber, ConnectFirstNumber, ConnectProvider } from "@/components/console/home/connect-number";
import { NumberCount, NumberList } from "@/components/console/number-list";
import { PageHeader } from "@/components/console/page-header";
import { api } from "@/lib/api";
import type { Home } from "@/lib/types";

export const metadata = { title: "Numbers" };

/** The same number cards as Home, with room to add one up to the workspace's limit. */
export default async function NumbersPage() {
  const h = await api<Home>("/home", { next: "/app/numbers" });
  const a = h.number_allowance;
  return (
    <ConnectProvider config={h.can_connect ? h.connect : null}>
      <PageHeader
        title="Numbers"
        description="Your WhatsApp numbers and how each is doing. Quality and limits come from Meta."
        action={
          h.numbers.length > 0 ? (
            <div className="flex items-center gap-3">
              <NumberCount {...a} />
              {h.can_connect && <AddNumber full={a.used >= a.limit} />}
            </div>
          ) : undefined
        }
      />
      <div className="max-w-3xl">
        <NumberList
          numbers={h.numbers}
          empty={h.can_connect ? <ConnectFirstNumber /> : <p className="text-[13px] text-muted-foreground">Ask an owner or admin to connect one.</p>}
        />
      </div>
    </ConnectProvider>
  );
}
