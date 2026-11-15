"use client";

import type { Branch } from "@/lib/api/types";

export type BranchAccess = { allBranches: boolean; branchIds: string[] };

/** Acceso a sucursales: todas (también las que se creen después) o algunas en particular. */
export function BranchAccessField({
  branches,
  value,
  onChange,
}: {
  branches: Branch[];
  value: BranchAccess;
  onChange: (value: BranchAccess) => void;
}) {
  const active = branches.filter((branch) => branch.isActive);
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-sm font-medium text-slate-800">Sucursales</legend>
      <label className="flex min-h-11 items-center gap-3 text-sm">
        <input type="radio" className="size-5" checked={value.allBranches} onChange={() => onChange({ allBranches: true, branchIds: [] })} />
        Todas, incluidas las que se creen después
      </label>
      <label className="flex min-h-11 items-center gap-3 text-sm">
        <input type="radio" className="size-5" checked={!value.allBranches} onChange={() => onChange({ allBranches: false, branchIds: value.branchIds })} />
        Solo algunas
      </label>
      {!value.allBranches && (
        <div className="ml-8 flex flex-col">
          {active.map((branch) => (
            <label key={branch.id} className="flex min-h-11 items-center gap-3 text-sm">
              <input
                type="checkbox"
                className="size-5"
                checked={value.branchIds.includes(branch.id)}
                onChange={(event) =>
                  onChange({
                    allBranches: false,
                    branchIds: event.target.checked ? [...value.branchIds, branch.id] : value.branchIds.filter((id) => id !== branch.id),
                  })
                }
              />
              {branch.name}
            </label>
          ))}
          {value.branchIds.length === 0 && <p className="text-sm text-red-700">Elige al menos una sucursal.</p>}
        </div>
      )}
    </fieldset>
  );
}

/** Cuerpo para la API: con "todas" no se envían sucursales específicas. */
export function branchAccessBody(value: BranchAccess) {
  return value.allBranches ? { allBranches: true } : { allBranches: false, branchIds: value.branchIds };
}

export function isBranchAccessValid(value: BranchAccess): boolean {
  return value.allBranches || value.branchIds.length > 0;
}
