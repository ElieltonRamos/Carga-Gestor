import { Component, computed, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { Router } from '@angular/router';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { Cargo, CargoDelivery, CargoDeliveryDto, CreateCargoDto } from '../../cargo-overview/types/cargo';
import { CargosService } from '../../cargo-overview/services/cargos.service';
import { DriverSelect } from '../../../shared/components/driver-select/driver-select';
import { Driver } from '../../../features/drivers/types/driver';
import { ProductSelect } from '../../../shared/components/product-select/product-select';
import { Product } from '../../../features/products/types/product';
import { ClientSelect } from '../../../shared/components/client-select/client-select';
import { Client } from '../../../features/clients/types/client';
import {
  applyProduct,
  createItemGroup,
  releaseVolumes,
  unlinkProduct,
  volumesPerUnit,
} from '../../../shared/utils/item-form';
import {
  applyClient,
  createClientGroup,
  unlinkClient,
  toClientDto,
} from '../../../shared/utils/client-form';
import { NotificationService } from '../../../shared/toastr/notification.service';

type Phase = 'config' | 'wizard' | 'done';
type CargoConfig = Omit<CreateCargoDto, 'deliveries'> & { totalDestinations: number };

interface SummaryRow {
  key: string | number;
  romaneioNumber?: string;
  clientName: string;
  clientCity: string;
  itemsCount: number;
  delivery: CargoDelivery | null;
}

const todayInSaoPaulo = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());

@Component({
  selector: 'app-cargo-registration',
  imports: [ReactiveFormsModule, DriverSelect, ProductSelect, ClientSelect],
  templateUrl: './cargo-registration.html',
})
export class CargoRegistration {
  private readonly cargosService = inject(CargosService);
  private readonly router = inject(Router);
  private readonly fb = inject(FormBuilder);
  private readonly notification = inject(NotificationService);
  protected readonly volumesPerUnit = volumesPerUnit;

  readonly steps = ['Configuração Inicial', 'Entregas', 'Resumo Final'];

  phase = signal<Phase>('config');
  currentIndex = signal(0);
  isSaving = signal(false);
  errorMessage = signal<string | null>(null);
  configError = signal<string | null>(null);
  printingDelivery = signal<CargoDelivery | null>(null);

  private config = signal<CargoConfig | null>(null);
  private drafts = signal<CargoDeliveryDto[]>([]);
  cargo = signal<Cargo | null>(null);

  isResuming = computed(() => this.config() !== null);

  cargoConfigForm = this.fb.group({
    totalDestinations: [1, [Validators.required, Validators.min(1)]],
    loadOrder: [''],
    loadDate: ['', Validators.required],
    issueDate: [todayInSaoPaulo(), Validators.required],
    driverId: [null as number | null],
    driverName: [''],
    driverPhone: [''],
    truck: [''],
    inspectionResponsible: [''],
    organizationResponsible: [''],
    assistant1: [''],
  });

  deliveryForm = this.fb.group({
    biddingNumber: [''],
    modality: [''],
    hasInstallation: [false],
    client: createClientGroup(this.fb),
    items: this.fb.array([createItemGroup(this.fb)]),
  });

  get itemsControls() {
    return this.deliveryForm.controls.items.controls;
  }

  onProductSelected(index: number, product: Product): void {
    applyProduct(this.itemsControls[index], product);
  }

  onProductNameChanged(index: number, name: string): void {
    unlinkProduct(this.itemsControls[index], name);
  }

  onVolumesInput(index: number): void {
    releaseVolumes(this.itemsControls[index]);
  }

  onClientSelected(client: Client | null): void {
    if (client) {
      applyClient(this.deliveryForm.controls.client, client);
    } else {
      unlinkClient(this.deliveryForm.controls.client);
    }
  }

  onClientFieldInput(control: string): void {
    if (control === 'name' || control === 'document') {
      unlinkClient(this.deliveryForm.controls.client);
    }
  }

  onClientUnlink(): void {
    unlinkClient(this.deliveryForm.controls.client);
  }

  totalDestinations = computed(() => this.config()?.totalDestinations ?? 0);

  isLastStep = computed(() => this.currentIndex() + 1 >= this.totalDestinations());

  currentStepIndex = computed(() => {
    if (this.phase() === 'config') return 0;
    if (this.phase() === 'wizard') return 1;
    return 2;
  });

  progress = computed(() => ((this.currentStepIndex() + 1) / this.steps.length) * 100);

  summaryRows = computed<SummaryRow[]>(() => {
    const saved = this.cargo()?.deliveries;
    if (saved) {
      return saved.map((d: any) => ({
        key: d.id,
        romaneioNumber: d.romaneioNumber,
        clientName: d.clientName,
        clientCity: d.clientCity,
        itemsCount: d.items.length,
        delivery: d,
      }));
    }
    return this.drafts().map((d, i) => ({
      key: `draft-${i}`,
      romaneioNumber: undefined,
      clientName: d.client?.name ?? '',
      clientCity: d.client?.city ?? '',
      itemsCount: d.items.length,
      delivery: null,
    }));
  });

  startCargo(): void {
    if (this.cargoConfigForm.invalid) {
      this.cargoConfigForm.markAllAsTouched();
      this.notification.warning('Preencha os campos obrigatórios da configuração.');
      return;
    }

    const value = this.cargoConfigForm.getRawValue();
    const resuming = this.config() !== null;
    const minDestinations = this.currentIndex() + 1;

    if (resuming && value.totalDestinations! < minDestinations) {
      const message = `Há ${this.currentIndex()} entrega(s) já preenchida(s) e a atual em edição. O número de destinos deve ser no mínimo ${minDestinations}.`;
      this.configError.set(message);
      this.notification.warning(message);
      return;
    }

    this.configError.set(null);
    this.errorMessage.set(null);
    this.config.set({
      totalDestinations: value.totalDestinations!,
      loadOrder: value.loadOrder?.trim() || null,
      loadDate: value.loadDate!,
      issueDate: value.issueDate!,
      driverId: value.driverId ?? null,
      driverName: value.driverName?.trim() || null,
      driverPhone: value.driverPhone?.trim() || null,
      truck: value.truck || undefined,
      inspectionResponsible: value.inspectionResponsible || undefined,
      organizationResponsible: value.organizationResponsible || undefined,
      assistant1: value.assistant1 || undefined,
    });
    this.phase.set('wizard');

    if (resuming) return;

    this.drafts.set([]);
    this.cargo.set(null);
    this.currentIndex.set(0);
    this.resetDeliveryForm();
  }

  onDriverSelected(driver: Driver | null): void {
    this.cargoConfigForm.patchValue({
      driverId: driver?.id ?? null,
      driverName: driver?.name ?? '',
      driverPhone: driver?.phone ?? '',
    });
  }

  onDriverNameChanged(name: string): void {
    this.cargoConfigForm.patchValue({ driverId: null, driverName: name });
  }

  backToConfig(): void {
    this.errorMessage.set(null);
    this.configError.set(null);
    this.phase.set('config');
  }

  async confirmDelivery(): Promise<void> {
    if (this.deliveryForm.invalid) {
      this.deliveryForm.markAllAsTouched();
      this.notification.warning('Preencha os campos obrigatórios da entrega.');
      return;
    }

    const config = this.config();
    if (!config) return;

    const delivery = this.buildDelivery();

    if (!this.isLastStep()) {
      this.drafts.update((list) => [...list, delivery]);
      this.currentIndex.update((i) => i + 1);
      this.resetDeliveryForm();
      return;
    }

    this.isSaving.set(true);
    this.errorMessage.set(null);

    try {
      const { totalDestinations: _total, ...header } = config;
      const cargo = await firstValueFrom(
        this.cargosService.create({ ...header, deliveries: [...this.drafts(), delivery] }),
      );
      this.cargo.set(cargo);
      this.notification.success('Carga criada com sucesso.');
      this.phase.set('done');
    } catch (error) {
      const message = this.extractErrorMessage(error);
      this.errorMessage.set(message);
      this.notification.error(message);
    } finally {
      this.isSaving.set(false);
    }
  }

  addItem(): void {
    this.deliveryForm.controls.items.push(createItemGroup(this.fb));
  }

  removeItem(index: number): void {
    if (this.deliveryForm.controls.items.length > 1) {
      this.deliveryForm.controls.items.removeAt(index);
    }
  }

  printDeliveryRomaneio(delivery: CargoDelivery): void {
    this.printingDelivery.set(delivery);
    setTimeout(() => window.print(), 0);
  }

  goToDetail(deliveryId: number): void {
    const cargoId = this.cargo()?.id;
    if (cargoId === undefined) return;
    this.router.navigate(['/cargas', cargoId, 'entregas', deliveryId]);
  }

  goToDashboard(): void {
    this.router.navigate(['/cargas']);
  }

  startNewCargo(): void {
    this.config.set(null);
    this.drafts.set([]);
    this.cargo.set(null);
    this.errorMessage.set(null);
    this.configError.set(null);
    this.phase.set('config');
    this.currentIndex.set(0);
    this.printingDelivery.set(null);
    this.cargoConfigForm.reset({
      totalDestinations: 1,
      loadOrder: '',
      loadDate: '',
      issueDate: todayInSaoPaulo(),
      driverId: null,
      driverName: '',
      driverPhone: '',
      truck: '',
      inspectionResponsible: '',
      organizationResponsible: '',
      assistant1: '',
    });
  }

  private buildDelivery(): CargoDeliveryDto {
    const value = this.deliveryForm.getRawValue();
    return {
      biddingNumber: value.biddingNumber || undefined,
      modality: value.modality || undefined,
      hasInstallation: value.hasInstallation ?? false,
      clientId: value.client.id ?? undefined,
      client: toClientDto(this.deliveryForm.controls.client),
      items: value.items.map((item) => ({
        productId: item.productId ?? undefined,
        product: item.product!,
        quantity: item.quantity!,
        volumeCount: item.volumeCount != null ? item.volumeCount * item.quantity! : undefined,
        weight: item.weight ?? null,
        notes: item.notes || undefined,
      })),
    };
  }

  private extractErrorMessage(error: unknown): string {
    if (error instanceof HttpErrorResponse) {
      const message = error.error?.message;
      if (Array.isArray(message)) return message.join(' · ');
      if (typeof message === 'string') return message;
    }
    return 'Não foi possível salvar a carga. Tente novamente.';
  }

  private resetDeliveryForm(): void {
    const items = this.deliveryForm.controls.items;
    while (items.length > 0) {
      items.removeAt(0);
    }
    items.push(createItemGroup(this.fb));

    this.deliveryForm.patchValue({
      biddingNumber: '',
      modality: '',
      hasInstallation: false,
      client: {
        id: null,
        name: '',
        document: '',
        address: '',
        neighborhood: '',
        city: '',
        state: '',
        zipCode: '',
        phone: '',
      },
    });
  }
}
