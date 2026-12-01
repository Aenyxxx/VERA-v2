// Decision 49: the shared confirm flow. A valid submit opens the confirm; Cancel / Escape sends nothing; Confirm sends
// exactly once with the submitted values.
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useForm } from "react-hook-form";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ConfirmDialog } from "./ConfirmDialog";
import { useConfirmedSubmit } from "./useConfirmedSubmit";

const send = vi.fn();

function NameForm() {
  const { register, handleSubmit, formState } = useForm({ defaultValues: { name: "" } });
  const confirm = useConfirmedSubmit(send);
  return (
    <>
      <form noValidate onSubmit={handleSubmit(confirm.ask)}>
        <label htmlFor="name">Name</label>
        <input id="name" {...register("name", { required: "Enter a name" })} />
        {formState.errors.name && <p role="alert">{formState.errors.name.message}</p>}
        <button type="submit">Save</button>
      </form>
      <ConfirmDialog {...confirm.confirmProps} title={`Save ${confirm.values?.name}?`} description="It is saved." confirmLabel="Yes, save" />
    </>
  );
}

beforeEach(() => vi.clearAllMocks());

describe("useConfirmedSubmit (decision 49)", () => {
  it("an invalid form shows its error and opens no confirm", async () => {
    const user = userEvent.setup();
    render(<NameForm />);
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Enter a name");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(send).not.toHaveBeenCalled();
  });

  it("submit opens the confirm with the values; Cancel closes it, sends nothing and keeps the form", async () => {
    const user = userEvent.setup();
    render(<NameForm />);
    await user.type(screen.getByLabelText("Name"), "Ana");
    await user.click(screen.getByRole("button", { name: "Save" }));
    const dialog = await screen.findByRole("dialog", { name: "Save Ana?" });
    expect(dialog).toHaveTextContent("It is saved.");
    expect(send).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(send).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Name")).toHaveValue("Ana");
  });

  it("Escape closes the confirm and sends nothing", async () => {
    const user = userEvent.setup();
    render(<NameForm />);
    await user.type(screen.getByLabelText("Name"), "Ana");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await screen.findByRole("dialog", { name: "Save Ana?" });
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(send).not.toHaveBeenCalled();
  });

  it("Confirm sends exactly once with the submitted values, even on a double click", async () => {
    const user = userEvent.setup();
    render(<NameForm />);
    await user.type(screen.getByLabelText("Name"), "Ana");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await user.dblClick(await screen.findByRole("button", { name: "Yes, save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith({ name: "Ana" });
  });

  it("each new submit asks again", async () => {
    const user = userEvent.setup();
    render(<NameForm />);
    await user.type(screen.getByLabelText("Name"), "Ana");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await user.click(await screen.findByRole("button", { name: "Yes, save" }));
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("dialog", { name: "Save Ana?" })).toBeInTheDocument();
    expect(send).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole("button", { name: "Yes, save" }));
    await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
  });
});
