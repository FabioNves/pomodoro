"use client";

// "+ Project", "Edit project…" and an idea's "Start": a window with the
// project form and nothing else (`initial` fills it in without making it an
// edit, as when an idea starts). The area's ⋮ modal (ProjectManageModal) stays for the area
// itself and for reordering and deleting projects. A new project also offers
// "Suggest projects" (`onSuggest`): the AI proposes several for the area.

import React, { useState } from "react";
import ModalShell from "@/components/planner/ModalShell";
import { ProjectForm } from "@/components/planner/ProjectManageModal";
import { Locked } from "@/components/access/Gate";
import { IconSparkle } from "@/components/planner/MilestoneBits";
import { isSignedIn } from "@/lib/plannerApi";

export default function ProjectFormModal({ open, milestone = null, initial = null, title = null, submitLabel = null, note = null, area, functions, goals, onSuggest = null, onSave, onClose }) {
  const [error, setError] = useState("");
  const close = () => {
    setError("");
    onClose();
  };
  return (
    <ModalShell
      open={open}
      onClose={close}
      title={title || (milestone ? "Edit project" : "New project")}
      closeOnBackdrop={false}
      bodyClassName="p-4 sm:p-5"
      headerRight={
        onSuggest && !milestone && !initial ? (
          <Locked feature="ai_project_planning">
            <button
              type="button"
              className="shrink-0 inline-flex items-center gap-1 rounded-lg border border-edge bg-surface-2 px-2.5 py-1 text-xs font-medium text-primary hover:bg-surface-hover"
              onClick={() => {
                close();
                onSuggest();
              }}
            >
              <IconSparkle className="w-3.5 h-3.5" />
              Suggest projects
            </button>
          </Locked>
        ) : null
      }
    >
      {note ? <p className="mb-3 rounded-lg bg-warning-soft px-3 py-2 text-xs text-fg">{note}</p> : null}
      <ProjectForm
        key={milestone?._id || initial?.key || "new"}
        bare
        initial={milestone || initial}
        functions={functions}
        goals={goals}
        areaId={area._id}
        signedIn={isSignedIn()}
        submitLabel={submitLabel || (milestone ? "Save" : "Create project")}
        onCancel={close}
        onSubmit={async (data) => {
          setError("");
          try {
            await onSave(data);
            close();
          } catch (e) {
            setError(e?.message || "Could not save the project. Try again.");
          }
        }}
      />
      {error ? (
        <p className="mt-2 text-sm text-danger" role="alert">
          {error}
        </p>
      ) : null}
    </ModalShell>
  );
}
