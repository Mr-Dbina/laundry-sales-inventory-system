// SCR-6 Inventory and SCR-7 Item form / FLOW-6.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PackagePlus, Pencil, SlidersHorizontal, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { DataTable } from '../components/DataTable';
import { Dialog } from '../components/Dialog';
import { usePageTitle } from '../components/Layout';
import { useToast } from '../components/Toast';
import {
  Alert,
  Button,
  Chip,
  DECIMAL,
  DIGITS,
  EmptyState,
  ErrorState,
  Field,
  IconButton,
  Input,
  PageHeader,
  Select,
  SIGNED_DECIMAL,
  SkeletonRows,
  SubmitButton,
} from '../components/ui';
import { api, errorMessage, qk, type Item, type User } from '../lib/api';
import { can } from '../lib/auth';
import { milliInput, parseMilli, qty, stockWithLoads } from '../lib/format';

type Modal =
  { kind: 'item'; item?: Item } | { kind: 'restock' | 'adjust' | 'delete'; item: Item } | null;

const UNITS = ['kg', 'L', 'pcs'].map((u) => ({ value: u, label: u }));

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
  const [modal, setModal] = useState<Modal>(null);
  const manage = can(user, 'inventory.manage');
  const query = useQuery({
    queryKey: qk.items,
    queryFn: () => api<Item[]>('GET', '/inventory-items'),
  });

  const addButton = manage && (
    <Button variant="primary" onClick={() => setModal({ kind: 'item' })}>
      Add item
    </Button>
  );

  return (
    <>
      <PageHeader title="Inventory" action={addButton} />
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
              cell: (i) => <span className="break-words">{i.name}</span>,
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
                    align: 'right' as const,
                    cell: (i: Item) => (
                      <div className="flex justify-end gap-1">
                        <IconButton
                          label={`Restock ${i.name}`}
                          onClick={() => setModal({ kind: 'restock', item: i })}
                        >
                          <PackagePlus aria-hidden className="size-4" />
                        </IconButton>
                        <IconButton
                          label={`Adjust ${i.name}`}
                          onClick={() => setModal({ kind: 'adjust', item: i })}
                        >
                          <SlidersHorizontal aria-hidden className="size-4" />
                        </IconButton>
                        <IconButton
                          label={`Edit ${i.name}`}
                          onClick={() => setModal({ kind: 'item', item: i })}
                        >
                          <Pencil aria-hidden className="size-4" />
                        </IconButton>
                        <IconButton
                          label={`Delete ${i.name}`}
                          variant="danger"
                          onClick={() => setModal({ kind: 'delete', item: i })}
                        >
                          <Trash2 aria-hidden className="size-4" />
                        </IconButton>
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
      {modal?.kind === 'delete' && <DeleteItem item={modal.item} onClose={() => setModal(null)} />}
    </>
  );
}

function ItemForm({ item, onClose }: { item?: Item; onClose: () => void }) {
  const [name, setName] = useState(item?.name ?? '');
  const [unit, setUnit] = useState(item?.unit ?? '');
  const [threshold, setThreshold] = useState(item ? milliInput(item.lowStockThresholdMilli) : '0');
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const refresh = useRefreshItems();
  const toast = useToast();
  const save = useMutation({
    mutationFn: (lowStockThresholdMilli: number) =>
      item
        ? api('PATCH', `/inventory-items/${item.id}`, {
            name: name.trim(),
            unit,
            lowStockThresholdMilli,
          })
        : api('POST', '/inventory-items', {
            name: name.trim(),
            unit,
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
      unit: UNITS.some((u) => u.value === unit) ? undefined : 'Choose kg, L, or pcs.',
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
        <Select
          label="Unit"
          options={UNITS}
          value={unit}
          onChange={setUnit}
          placeholder="kg, L, or pcs"
          error={errors.unit}
        />
        <Field
          label="Low-stock threshold"
          hint="Whole number, same unit as above."
          error={errors.threshold}
        >
          {(a) => (
            <Input
              {...a}
              inputMode="numeric"
              value={threshold}
              onChange={(e) => DIGITS.test(e.target.value) && setThreshold(e.target.value)}
            />
          )}
        </Field>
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
  const [error, setError] = useState<string>();
  const refresh = useRefreshItems();
  const toast = useToast();
  const restock = kind === 'restock';
  const save = useMutation({
    mutationFn: (m: number) =>
      restock
        ? api('POST', `/inventory-items/${item.id}/restock`, { qtyMilli: m })
        : api('POST', `/inventory-items/${item.id}/adjust`, { deltaMilli: m }),
    onSuccess: () => {
      refresh();
      toast(restock ? 'Stock added.' : 'Stock adjusted.');
      onClose();
    },
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const m = parseMilli(amount, !restock);
    const err =
      m === null || m === 0 || (restock && m < 0)
        ? restock
          ? 'Enter a quantity more than zero.'
          : 'Enter a change that is not zero, like -1 or 2.5.'
        : undefined;
    setError(err);
    if (!err) save.mutate(m!);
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
          error={error}
        >
          {(a) => (
            <Input
              {...a}
              autoFocus
              inputMode="decimal"
              value={amount}
              onChange={(e) =>
                (restock ? DECIMAL : SIGNED_DECIMAL).test(e.target.value) &&
                setAmount(e.target.value)
              }
            />
          )}
        </Field>
      </form>
    </Dialog>
  );
}

/** Soft delete: past orders and stock movements keep the item; it is hidden everywhere. */
function DeleteItem({ item, onClose }: { item: Item; onClose: () => void }) {
  const refresh = useRefreshItems();
  const toast = useToast();
  const del = useMutation({
    mutationFn: () => api('DELETE', `/inventory-items/${item.id}`),
    onSuccess: () => {
      refresh();
      toast('Item deleted.');
      onClose();
    },
  });
  return (
    <Dialog
      title={`Delete ${item.name}?`}
      onClose={onClose}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="danger" loading={del.isPending} onClick={() => del.mutate()}>
            Delete item
          </Button>
        </div>
      }
    >
      {del.isError && <Alert>{errorMessage(del.error)}</Alert>}
      <p>
        It disappears from Inventory and Soap mapping and is no longer deducted. Past orders keep
        their history.
      </p>
    </Dialog>
  );
}
