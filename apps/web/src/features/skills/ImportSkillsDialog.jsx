import { FileUp, Loader2 } from "lucide-react";
import { useId, useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

import { useImportPreview, useImportSkills } from "./api";

const RESULT = {
  add: { label: "New skill", tone: "text-success" },
  add_aliases: { label: "New wording", tone: "text-primary" },
  unchanged: { label: "Already in the bank", tone: "text-muted-foreground" },
  error: { label: "Skipped", tone: "text-error" },
};

/**
 * Decision 50 Part A: Import list. A CSV with the columns skill, category, aliases (wordings separated by ";" or "|")
 * is checked by the API first (Preview: nothing saved; each line's result and why), then imported after a confirm.
 * Lines with a problem are skipped; the others are saved together.
 */
export function ImportSkillsDialog({ open, onClose }) {
  const fileId = useId();
  const preview = useImportPreview();
  const importSkills = useImportSkills();
  const [csv, setCsv] = useState("");
  const [fileName, setFileName] = useState("");
  const [confirming, setConfirming] = useState(false);

  function reset() {
    setCsv("");
    setFileName("");
    preview.reset();
    importSkills.reset();
  }

  const plan = preview.data;
  const importable = plan ? plan.summary.add + plan.summary.addAliases : 0;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) return;
        reset();
        onClose();
      }}
    >
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Import skills</DialogTitle>
          <DialogDescription>
            A CSV file with the columns <span className="font-semibold">skill, category, aliases</span>. Separate several
            wordings with &quot;;&quot;, e.g. <span className="font-mono">Cashiering,Customer-facing,cashier work; till operation</span>
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" variant="secondary" onClick={() => document.getElementById(fileId)?.click()}>
              <FileUp aria-hidden="true" />
              Choose CSV file
            </Button>
            {fileName && <span className="text-body-sm text-heading">{fileName}</span>}
            <label htmlFor={fileId} className="sr-only">
              Choose a CSV file
            </label>
            <input
              id={fileId}
              type="file"
              accept=".csv,text/csv"
              className="sr-only"
              onChange={async (event) => {
                const file = event.target.files[0];
                event.target.value = "";
                if (!file) return;
                setFileName(file.name);
                setCsv(await file.text());
                preview.reset();
              }}
            />
          </div>
          <Label htmlFor={`${fileId}-text`}>Or paste the list</Label>
          <Textarea
            id={`${fileId}-text`}
            rows={5}
            value={csv}
            placeholder={"skill,category,aliases\nCashiering,Customer-facing,cashier work; till operation"}
            onChange={(event) => {
              setCsv(event.target.value);
              preview.reset();
            }}
          />
          {preview.error && (
            <p role="alert" className="rounded-md bg-error-soft px-3 py-2 text-body text-error">
              {preview.error.message}
            </p>
          )}
        </div>

        {plan && (
          <section aria-label="Import preview" className="flex flex-col gap-3">
            <p className="text-body text-heading">
              {plan.summary.add} new {plan.summary.add === 1 ? "skill" : "skills"}, {plan.summary.addAliases} with new wording,{" "}
              {plan.summary.unchanged} already in the bank, {plan.summary.errors} skipped
              {plan.summary.newCategories.length > 0 && ` · new categories: ${plan.summary.newCategories.join(", ")}`}
            </p>
            <div className="max-h-72 overflow-auto rounded-lg ring-1 ring-border">
              <table className="w-full text-body-sm">
                <thead className="sticky top-0 bg-surface-subtle text-left text-label-sm text-heading">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Line</th>
                    <th className="px-3 py-2 font-semibold">Skill</th>
                    <th className="px-3 py-2 font-semibold">Category</th>
                    <th className="px-3 py-2 font-semibold">Other names on resumes</th>
                    <th className="px-3 py-2 font-semibold">Result</th>
                  </tr>
                </thead>
                <tbody>
                  {plan.rows.map((row) => (
                    <tr key={row.line} className="border-t">
                      <td className="px-3 py-2 tabular">{row.line}</td>
                      <td className="px-3 py-2 font-medium text-heading">{row.skill || "—"}</td>
                      <td className="px-3 py-2">{row.category || "—"}</td>
                      <td className="px-3 py-2">{row.aliases.join(", ") || "—"}</td>
                      <td className={cn("px-3 py-2", RESULT[row.action].tone)}>
                        {RESULT[row.action].label}
                        {row.message && <span className="block text-muted-foreground">{row.message}</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        <DialogFooter>
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              reset();
              onClose();
            }}
          >
            Cancel
          </Button>
          {plan ? (
            <Button type="button" disabled={importable === 0} onClick={() => setConfirming(true)}>
              Import {importable} {importable === 1 ? "line" : "lines"}
            </Button>
          ) : (
            <Button type="button" disabled={!csv.trim() || preview.isPending} onClick={() => preview.mutate(csv)}>
              {preview.isPending && <Loader2 className="animate-spin" aria-hidden="true" />}
              Preview
            </Button>
          )}
        </DialogFooter>

        <ConfirmDialog
          open={confirming}
          onOpenChange={(next) => !next && setConfirming(false)}
          title="Import these skills?"
          description={`${plan?.summary.add ?? 0} new skills and new wording for ${plan?.summary.addAliases ?? 0} are saved together. ${plan?.summary.errors ?? 0} lines with a problem are skipped.`}
          confirmLabel="Import"
          pending={importSkills.isPending}
          error={importSkills.error?.message}
          onConfirm={() =>
            importSkills.mutate(csv, {
              onSuccess: (result) => {
                toast.success(
                  `Imported: ${result.added} new skills, ${result.aliasesAdded} new wordings${result.categoriesAdded ? `, ${result.categoriesAdded} new categories` : ""}.`,
                );
                setConfirming(false);
                reset();
                onClose();
              },
            })
          }
        />
      </DialogContent>
    </Dialog>
  );
}
