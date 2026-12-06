// MetricTile's optional caption (decision 57 Reports: "45% of endorsed"): after the number, muted; the label and the
// number stay direct siblings (label first), in both looks.
import { render, screen } from "@testing-library/react";
import { Send } from "lucide-react";
import { describe, expect, it } from "vitest";

import { MetricTile } from "./MetricTile";

describe("MetricTile caption", () => {
  it.each([
    ["tinted (icon)", { icon: Send, tone: "info" }],
    ["white accent", {}],
  ])("%s: label → number → caption", (_, props) => {
    render(<MetricTile label="Deployed" value={23} caption="45% of endorsed" {...props} />);
    const number = screen.getByText("Deployed").nextElementSibling;
    expect(number).toHaveTextContent("23");
    expect(number.nextElementSibling).toHaveTextContent("45% of endorsed");
    expect(number.nextElementSibling).toHaveClass("text-muted-foreground");
  });

  it("no caption → nothing after the number", () => {
    render(<MetricTile label="Endorsed" value={5} icon={Send} />);
    expect(screen.getByText("5")).toBeInTheDocument();
    expect(screen.getByText("Endorsed").nextElementSibling.nextElementSibling).toBeNull();
  });
});
