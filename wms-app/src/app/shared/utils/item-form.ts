import { FormBuilder, Validators } from '@angular/forms';
import { Product } from '../../features/products/types/product';

export function createItemGroup(fb: FormBuilder) {
  return fb.group({
    id: fb.control<number | null>(null),
    productId: fb.control<number | null>(null),
    unitVolumes: fb.control<number | null>(null), // não é mais usado, mantido para não quebrar o patchValue
    code: [''],
    product: ['', Validators.required],
    quantity: [1, [Validators.required, Validators.min(1)]],
    // volumes POR UNIDADE; o total é calculado ao salvar
    volumeCount: [1, [Validators.required, Validators.min(1), Validators.max(9999)]],
    weight: fb.control<number | null>(null),
    notes: [''],
  });
}

export type ItemGroup = ReturnType<typeof createItemGroup>;

export function applyProduct(group: ItemGroup, product: Product): void {
  group.patchValue({
    productId: product.id,
    code: String(product.id),
    product: product.name,
  });
  if (product.weight !== null) group.controls.weight.setValue(product.weight);
  if (product.volumeCount !== null) group.controls.volumeCount.setValue(product.volumeCount);
}

// Sem recálculo automático, não há mais o que liberar
export function releaseVolumes(_group: ItemGroup): void {}

// Digitar um nome desvincula o produto escolhido; o backend vincula ou cria pelo nome
export function unlinkProduct(group: ItemGroup, name: string): void {
  group.patchValue({ productId: null, unitVolumes: null, code: '', product: name });
}

// volumeCount guarda o total (volumes do produto × quantidade).
// Se não divide certo (volumes editados à mão), devolve o total.
export function volumesPerUnit(item: {
  volumeCount?: number | null;
  quantity: number;
}): number | null {
  const total = item.volumeCount;
  if (total == null) return null;
  const units = item.quantity > 0 ? item.quantity : 1;
  return total % units === 0 ? total / units : total;
}