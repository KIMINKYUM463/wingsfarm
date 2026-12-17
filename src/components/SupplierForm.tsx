"use client";

import { useState } from "react";
import type { OrderField, Supplier, TemplateColumn } from "@/types";
import { Button, Field, Select, TextInput } from "@/components/ui";
import { DEFAULT_TEMPLATE, TEMPLATE_FIELD_LABEL, TEMPLATE_PRESETS } from "@/lib/orders";
import { useAppStore } from "@/store/useAppStore";

const FIELDS = Object.keys(TEMPLATE_FIELD_LABEL) as OrderField[];

export function SupplierForm({ initial, onDone }: { initial: Supplier; onDone: () => void }) {
  const upsertSupplier = useAppStore((s) => s.upsertSupplier);
  const [name, setName] = useState(initial.name);
  const [contact, setContact] = useState(initial.contact ?? "");
  const [template, setTemplate] = useState<TemplateColumn[]>(initial.template?.length ? initial.template : DEFAULT_TEMPLATE);
  const setColumn = (index: number, patch: Partial<TemplateColumn>) => setTemplate((t) => t.map((c, i) => (i === index ? { ...c, ...patch } : c)));
  const moveColumn = (index: number, delta: number) =>
    setTemplate((t) => {
      const next = [...t];
      const [col] = next.splice(index, 1);
      next.splice(index + delta, 0, col);
      return next;
    });

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <Field label="공급처명">
          <TextInput value={name} onChange={(e) => setName(e.target.value)} placeholder="예: OO농장" />
        </Field>
        <Field label="연락처·메일 (선택)">
          <TextInput value={contact} onChange={(e) => setContact(e.target.value)} placeholder="010-… / 카톡 / 메일" />
        </Field>
      </div>

      <div>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-medium text-stone-600">발주서 양식 (공급처가 받는 엑셀의 열 순서)</p>
          <Select className="w-auto! py-1 text-xs" value="" onChange={(e) => e.target.value && setTemplate(TEMPLATE_PRESETS.find((p) => p.id === e.target.value)!.columns)}>
            <option value="">기본 양식 불러오기…</option>
            {TEMPLATE_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </Select>
        </div>
        <ul className="space-y-1.5">
          {template.map((col, i) => (
            <li key={i} className="flex items-center gap-1.5">
              <span className="w-5 text-right text-xs tabular-nums text-stone-400">{i + 1}</span>
              <TextInput className="py-1.5 text-xs" value={col.header} onChange={(e) => setColumn(i, { header: e.target.value })} aria-label={`${i + 1}번째 열 이름`} />
              <Select className="py-1.5 text-xs" value={col.field} onChange={(e) => setColumn(i, { field: e.target.value as OrderField })} aria-label={`${i + 1}번째 열 내용`}>
                {FIELDS.map((f) => (
                  <option key={f} value={f}>
                    {TEMPLATE_FIELD_LABEL[f]}
                  </option>
                ))}
              </Select>
              {col.field === "constant" && (
                <TextInput className="py-1.5 text-xs" value={col.value ?? ""} onChange={(e) => setColumn(i, { value: e.target.value })} placeholder="고정값" aria-label="고정 문구" />
              )}
              <Button variant="ghost" className="px-1.5 py-1" disabled={i === 0} onClick={() => moveColumn(i, -1)} aria-label="위로">
                ↑
              </Button>
              <Button variant="ghost" className="px-1.5 py-1" disabled={i === template.length - 1} onClick={() => moveColumn(i, 1)} aria-label="아래로">
                ↓
              </Button>
              <Button variant="danger" className="px-1.5 py-1" onClick={() => setTemplate((t) => t.filter((_, j) => j !== i))} aria-label="열 삭제">
                ✕
              </Button>
            </li>
          ))}
        </ul>
        <Button variant="secondary" className="mt-2 py-1 text-xs" onClick={() => setTemplate((t) => [...t, { header: "새 열", field: "constant", value: "" }])}>
          + 열 추가
        </Button>
      </div>

      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onDone}>
          취소
        </Button>
        <Button
          onClick={() => {
            upsertSupplier({ id: initial.id, name: name.trim(), contact: contact.trim() || undefined, template });
            onDone();
          }}
          disabled={!name.trim()}
        >
          저장
        </Button>
      </div>
    </div>
  );
}
