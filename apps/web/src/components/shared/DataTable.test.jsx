// DataTable's optional Total row (decision 57 Reports): a <tfoot> row keyed by column id, under every page; a column
// without a key gets an empty cell; nothing while loading or without the prop.
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { DataTable } from "./DataTable";

const columns = [
  { id: "role", accessorKey: "role", header: "Job role" },
  { id: "client", accessorKey: "client", header: "Client" },
  { id: "endorsed", accessorKey: "endorsed", header: "Endorsed" },
];
const data = [
  { role: "Cashier", client: "Kabayan Mart", endorsed: 2 },
  { role: "Store Crew", client: "ClayGo", endorsed: 1 },
];

describe("DataTable totals", () => {
  it("a Total row in the footer, cells by column id, empty where there is no key", () => {
    render(<DataTable columns={columns} data={data} totals={{ role: "Total", endorsed: 3 }} />);
    const rows = within(screen.getByRole("table")).getAllByRole("row");
    expect(rows).toHaveLength(4); // header + 2 rows + total
    const total = rows.at(-1);
    expect(total.closest("tfoot")).not.toBeNull();
    expect(within(total).getAllByRole("cell").map((c) => c.textContent)).toEqual(["Total", "", "3"]);
  });

  it("no totals prop → no footer; loading → no footer", () => {
    const { rerender } = render(<DataTable columns={columns} data={data} />);
    expect(within(screen.getByRole("table")).getAllByRole("row")).toHaveLength(3);
    expect(screen.getByRole("table").querySelector("tfoot")).toBeNull();
    rerender(<DataTable columns={columns} data={data} isLoading totals={{ role: "Total" }} />);
    expect(screen.getByRole("table").querySelector("tfoot")).toBeNull();
  });

  it("with paging, the Total row stays under each page", () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ role: `Role ${i}`, client: "C", endorsed: 1 }));
    render(<DataTable columns={columns} data={many} pageSize={10} totals={{ role: "Total", endorsed: 12 }} />);
    const rows = within(screen.getByRole("table")).getAllByRole("row");
    expect(rows).toHaveLength(12); // header + 10 + total
    expect(within(rows.at(-1)).getAllByRole("cell").map((c) => c.textContent)).toEqual(["Total", "", "12"]);
  });
});
