// SCR-6 Inventory and SCR-7 Item form / FLOW-6.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import type { Direction } from '../../shared/pricing';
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
  DirectionToggle,
  EmptyState,
  ErrorState,
  Field,
  IconButton,
  Input,
  PageHeader,
  SkeletonRows,
  SubmitButton,
} from '../components/ui';
import { api, errorMessage, qk, type Item, type User } from '../lib/api';
import { can } from '../lib/auth';
import { milliInput, parseMilli, qty, stockWithLoads } from '../lib/format';

type Modal = { kind: 'item'; item?: Item } | { kind: 'delete'; item: Item } | null;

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
      {modal?.kind === 'delete' && <DeleteItem item={modal.item} onClose={() => setModal(null)} />}
    </>
  );
}

function ItemForm({ item, onClose }: { item?: Item; onClose: () => void }) {
  const [name, setName] = useState(item?.name ?? '');
  const [threshold, setThreshold] = useState(item ? milliInput(item.lowStockThresholdMilli) : '0');
  const [direction, setDirection] = useState<Direction>('add');
  const [amount, setAmount] = useState('');
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const refresh = useRefreshItems();
  const toast = useToast();
  const save = useMutation({
    mutationFn: (body: {
      name: string;
      lowStockThresholdMilli: number;
      stock?: { direction: Direction; qtyMilli: number };
    }) =>
      item
        ? api('PATCH', `/inventory-items/${item.id}`, body)
        : api('POST', '/inventory-items', body),
    onSuccess: () => {
      refresh();
      toast('Item saved.');
      onClose();
    },
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const t = parseMilli(threshold);
    const m = amount.trim() ? parseMilli(amount) : undefined; // blank: stock stays as it is
    const errs = {
      name: name.trim() ? undefined : 'Item name is required.',
      threshold: t === null ? 'Enter 0 or more.' : undefined,
      amount:
        m === null || m === 0
          ? 'Enter a quantity more than zero, or leave it blank.'
          : item && m && direction === 'deduct' && m > item.quantityMilli
            ? `Only ${qty(Math.max(item.quantityMilli, 0))} pcs in stock.`
            : undefined,
    };
    setErrors(errs);
    if (!errs.name && !errs.threshold && !errs.amount)
      save.mutate({
        name: name.trim(),
        lowStockThresholdMilli: t!,
        stock: m ? { direction, qtyMilli: m } : undefined,
      });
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
        <Field label="Low-stock threshold" hint="Whole number, in pcs." error={errors.threshold}>
          {(a) => (
            <Input
              {...a}
              inputMode="numeric"
              value={threshold}
              onChange={(e) => DIGITS.test(e.target.value) && setThreshold(e.target.value)}
            />
          )}
        </Field>
        {item && (
          <>
            <p className="text-sm text-muted">
              Current stock: <span className="num text-text">{qty(item.quantityMilli)} pcs</span>
            </p>
            <DirectionToggle value={direction} onChange={setDirection} />
            <Field
              label="Quantity (pcs)"
              hint="Leave blank to keep the current stock."
              error={errors.amount}
            >
              {(a) => (
                <Input
                  {...a}
                  inputMode="decimal"
                  value={amount}
                  onChange={(e) => DECIMAL.test(e.target.value) && setAmount(e.target.value)}
                />
              )}
            </Field>
          </>
        )}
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
