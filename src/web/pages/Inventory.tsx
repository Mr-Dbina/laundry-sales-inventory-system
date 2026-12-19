// SCR-6 Inventory and SCR-7 Item form / FLOW-6.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { DataTable } from '../components/DataTable';
import { Dialog } from '../components/Dialog';
import { usePageTitle } from '../components/Layout';
import { useToast } from '../components/Toast';
import {
  Alert,
  Button,
  Chip,
  EmptyState,
  ErrorState,
  Field,
  Input,
  PageHeader,
  SkeletonRows,
  SubmitButton,
  Toggle,
} from '../components/ui';
import { api, errorMessage, qk, qs, type Item, type User } from '../lib/api';
import { can } from '../lib/auth';
import { milliInput, parseMilli, qty, stockWithLoads } from '../lib/format';

type Modal = { kind: 'item'; item?: Item } | { kind: 'restock' | 'adjust'; item: Item } | null;

const useRefreshItems = () => {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: ['items'] });
    qc.invalidateQueries({ queryKey: ['services'] });
    qc.invalidateQueries({ queryKey: ['summary'] });
  };
};

export function InventoryPage({ user }: { user: User }) {
  usePageTitle('Inventory');
  const [archived, setArchived] = useState(false);
  const [modal, setModal] = useState<Modal>(null);
  const manage = can(user, 'inventory.manage');
  const query = useQuery({
    queryKey: qk.items(archived),
    queryFn: () => api<Item[]>('GET', `/inventory-items${qs({ includeArchived: archived })}`),
  });

  const addButton = manage && (
    <Button variant="primary" onClick={() => setModal({ kind: 'item' })}>
      Add item
    </Button>
  );

  return (
    <>
      <PageHeader title="Inventory" action={addButton} />
      <div className="mb-4 max-w-xs">
        <Toggle label="Show archived" checked={archived} onChange={setArchived} />
      </div>
      {query.isPending ? (
        <SkeletonRows />
      ) : query.isError ? (
        <ErrorState message={errorMessage(query.error)} onRetry={() => query.refetch()} />
      ) : !query.data.length ? (
        <EmptyState message="No items yet. Add the soaps you use." action={addButton} />
      ) : (
        <DataTable
          caption="Inventory items"
          rows={query.data}
          rowKey={(i) => i.id}
          columns={[
            {
              header: 'Item',
              primary: true,
              cell: (i) => (
                <span className="break-words">
                  {i.name}
                  {!i.isActive && (
                    <span className="ml-2 text-sm font-normal text-muted">(archived)</span>
                  )}
                </span>
              ),
            },
            { header: 'Unit', cell: (i) => i.unit },
            {
              header: 'In stock',
              align: 'right',
              cell: (i) => (
                <span
                  className={i.quantityMilli < 0 ? 'font-semibold text-danger-text' : undefined}
                >
                  {stockWithLoads(i)}
                </span>
              ),
            },
            { header: 'Threshold', align: 'right', cell: (i) => qty(i.lowStockThresholdMilli) },
            {
              header: 'Status',
              cell: (i) =>
                i.quantityMilli < 0 ? (
                  <Chip tone="danger">Negative</Chip>
                ) : i.isLow ? (
                  <Chip tone="warning">Low</Chip>
                ) : (
                  <Chip tone="success">OK</Chip>
                ),
            },
            ...(manage
              ? [
                  {
                    header: 'Actions',
                    cell: (i: Item) => (
                      <div className="flex flex-wrap justify-end gap-2 sm:justify-start">
                        <Button
                          size="sm"
                          onClick={() => setModal({ kind: 'restock', item: i })}
                          aria-label={`Restock ${i.name}`}
                        >
                          Restock
                        </Button>
                        <Button
                          size="sm"
                          onClick={() => setModal({ kind: 'adjust', item: i })}
                          aria-label={`Adjust ${i.name}`}
                        >
                          Adjust
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setModal({ kind: 'item', item: i })}
                          aria-label={`Edit ${i.name}`}
                        >
                          Edit
                        </Button>
                      </div>
                    ),
                  },
                ]
              : []),
          ]}
        />
      )}
      {modal?.kind === 'item' && <ItemForm item={modal.item} onClose={() => setModal(null)} />}
      {(modal?.kind === 'restock' || modal?.kind === 'adjust') && (
        <StockForm kind={modal.kind} item={modal.item} onClose={() => setModal(null)} />
      )}
    </>
  );
}

function ItemForm({ item, onClose }: { item?: Item; onClose: () => void }) {
  const [name, setName] = useState(item?.name ?? '');
  const [unit, setUnit] = useState(item?.unit ?? '');
  const [threshold, setThreshold] = useState(item ? milliInput(item.lowStockThresholdMilli) : '0');
  const [active, setActive] = useState(item?.isActive ?? true);
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const refresh = useRefreshItems();
  const toast = useToast();
  const save = useMutation({
    mutationFn: (lowStockThresholdMilli: number) =>
      item
        ? api('PATCH', `/inventory-items/${item.id}`, {
            name: name.trim(),
            unit: unit.trim(),
            lowStockThresholdMilli,
            isActive: active,
          })
        : api('POST', '/inventory-items', {
            name: name.trim(),
            unit: unit.trim(),
            lowStockThresholdMilli,
          }),
    onSuccess: () => {
      refresh();
      toast('Item saved.');
      onClose();
    },
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const t = parseMilli(threshold);
    const errs = {
      name: name.trim() ? undefined : 'Item name is required.',
      unit: unit.trim() ? undefined : 'Unit is required.',
      threshold: t === null ? 'Enter 0 or more.' : undefined,
    };
    setErrors(errs);
    if (!errs.name && !errs.unit && !errs.threshold) save.mutate(t!);
  };

  return (
    <Dialog
      title={item ? 'Edit item' : 'Add item'}
      onClose={onClose}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <SubmitButton form="item" loading={save.isPending}>
            Save item
          </SubmitButton>
        </div>
      }
    >
      <form id="item" onSubmit={submit} noValidate className="flex flex-col gap-4">
        {save.isError && <Alert>{errorMessage(save.error)}</Alert>}
        <Field label="Item name" error={errors.name}>
          {(a) => (
            <Input
              {...a}
              autoFocus
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          )}
        </Field>
        <Field label="Unit (kg, L, pcs)" error={errors.unit}>
          {(a) => (
            <Input {...a} maxLength={20} value={unit} onChange={(e) => setUnit(e.target.value)} />
          )}
        </Field>
        <Field label="Low-stock threshold" hint="Same unit as above." error={errors.threshold}>
          {(a) => (
            <Input
              {...a}
              inputMode="decimal"
              value={threshold}
              onChange={(e) => setThreshold(e.target.value)}
            />
          )}
        </Field>
        {item && <Toggle label="Active" checked={active} onChange={setActive} />}
      </form>
    </Dialog>
  );
}

function StockForm({
  kind,
  item,
  onClose,
}: {
  kind: 'restock' | 'adjust';
  item: Item;
  onClose: () => void;
}) {
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<{ amount?: string; note?: string }>({});
  const refresh = useRefreshItems();
  const toast = useToast();
  const restock = kind === 'restock';
  const save = useMutation({
    mutationFn: (m: number) =>
      restock
        ? api('POST', `/inventory-items/${item.id}/restock`, {
            qtyMilli: m,
            note: note.trim() || null,
          })
        : api('POST', `/inventory-items/${item.id}/adjust`, { deltaMilli: m, note: note.trim() }),
    onSuccess: () => {
      refresh();
      toast(restock ? 'Stock added.' : 'Stock adjusted.');
      onClose();
    },
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const m = parseMilli(amount, !restock);
    const errs = {
      amount:
        m === null || m === 0 || (restock && m < 0)
          ? restock
            ? 'Enter a quantity more than zero.'
            : 'Enter a change that is not zero, like -1 or 2.5.'
          : undefined,
      note: !restock && !note.trim() ? 'Reason is required.' : undefined,
    };
    setErrors(errs);
    if (!errs.amount && !errs.note) save.mutate(m!);
  };

  return (
    <Dialog
      title={`${restock ? 'Restock' : 'Adjust'} ${item.name}`}
      onClose={onClose}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <SubmitButton form="stock" loading={save.isPending}>
            {restock ? 'Add stock' : 'Save adjustment'}
          </SubmitButton>
        </div>
      }
    >
      <form id="stock" onSubmit={submit} noValidate className="flex flex-col gap-4">
        <p className="text-sm text-muted">
          Current:{' '}
          <span className="num text-text">
            {qty(item.quantityMilli)} {item.unit}
          </span>
        </p>
        {save.isError && <Alert>{errorMessage(save.error)}</Alert>}
        <Field
          label={restock ? `Quantity (${item.unit})` : `Change (${item.unit})`}
          hint={restock ? undefined : 'Use a minus sign to remove stock, like -1.'}
          error={errors.amount}
        >
          {(a) => (
            <Input
              {...a}
              autoFocus
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          )}
        </Field>
        <Field label={restock ? 'Note' : 'Reason'} optional={restock} error={errors.note}>
          {(a) => (
            <Input {...a} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
          )}
        </Field>
      </form>
    </Dialog>
  );
}
