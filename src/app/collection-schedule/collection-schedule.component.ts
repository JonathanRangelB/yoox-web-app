import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  OnInit,
  signal,
  viewChild,
} from '@angular/core';
import { BreakpointObserver } from '@angular/cdk/layout';
import { toSignal } from '@angular/core/rxjs-interop';
import { map } from 'rxjs';
import { CommonModule, formatDate } from '@angular/common';
import {
  FormBuilder,
  FormGroup,
  FormsModule,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { RouterLink } from '@angular/router';

import { ButtonModule } from 'primeng/button';
import { DividerModule } from 'primeng/divider';
import { DropdownModule } from 'primeng/dropdown';
import { FieldsetModule } from 'primeng/fieldset';
import { IconFieldModule } from 'primeng/iconfield';
import { InputIconModule } from 'primeng/inputicon';
import { InputNumberModule } from 'primeng/inputnumber';
import { InputTextModule } from 'primeng/inputtext';
import { InputTextareaModule } from 'primeng/inputtextarea';
import { ConfirmationService, MessageService } from 'primeng/api';
import { ConfirmDialogModule } from 'primeng/confirmdialog';
import { SelectButtonModule } from 'primeng/selectbutton';
import { SidebarModule } from 'primeng/sidebar';
import { Table, TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { ToastModule } from 'primeng/toast';
import { TooltipModule } from 'primeng/tooltip';

import { getUserFromLocalStorage } from '../shared/utils/functions.utils';
import { ExcelExportService } from '../shared/services/excel-export.service';
import { CollectionScheduleService } from './services/collection-schedule.service';
import {
  CollectionScheduleDailyMetrics,
  CollectionScheduleDashboard,
  CollectionsPlanner,
  CollectionsPlannerPostRequest,
  FilterOption,
  TableColumn,
} from './interfaces/collection-schedule.interface';

type FilterMode = 'gerencia' | 'grupo' | 'agente';

@Component({
  selector: 'app-collection-schedule',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    ReactiveFormsModule,
    RouterLink,
    TableModule,
    InputTextModule,
    InputTextareaModule,
    InputNumberModule,
    DropdownModule,
    ButtonModule,
    SidebarModule,
    TagModule,
    IconFieldModule,
    InputIconModule,
    TooltipModule,
    ToastModule,
    DividerModule,
    FieldsetModule,
    ConfirmDialogModule,
    SelectButtonModule,
  ],
  providers: [MessageService, ConfirmationService],
  templateUrl: './collection-schedule.component.html',
  styleUrls: ['./collection-schedule.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CollectionScheduleComponent implements OnInit {
  readonly #service = inject(CollectionScheduleService);
  readonly #messageService = inject(MessageService);
  readonly #excelService = inject(ExcelExportService);
  readonly #confirmationService = inject(ConfirmationService);
  readonly #fb = inject(FormBuilder);

  readonly #breakpointObserver = inject(BreakpointObserver);
  readonly #mobileQuery = '(max-width: 767.98px)';
  readonly #isMobile = toSignal(
    this.#breakpointObserver
      .observe(this.#mobileQuery)
      .pipe(map((state) => state.matches)),
    { initialValue: this.#breakpointObserver.isMatched(this.#mobileQuery) }
  );

  get esMovil(): boolean {
    return this.#isMobile();
  }

  dashboardData = signal<CollectionScheduleDashboard | null>(null);
  scheduleData = signal<CollectionsPlanner[]>([]);
  loading = signal<boolean>(false);
  saving = signal<boolean>(false);
  selectedRecord = signal<CollectionsPlanner | null>(null);
  filterMenuOpen = signal<boolean>(false);
  exporting = signal<boolean>(false);
  selectedDailyMetric = signal<CollectionScheduleDailyMetrics | null>(null);
  showingFilteredTotal = signal(false);
  editForm!: FormGroup;

  currentUser = getUserFromLocalStorage();
  hasAccess = computed(() =>
    ['USUARIO NORMAL', 'ADMINISTRADOR'].includes(
      this.currentUser?.ROL.toUpperCase() || ''
    )
  );

  editSection = viewChild<ElementRef>('editSection');
  tableRef = viewChild<Table>('dt');

  isRecordLocked = computed(() => {
    const record = this.selectedRecord();
    return (
      record?.current_status === 'CANCELADO' ||
      (record?.current_status === 'AUTORIZADO' && record.captured_account !== 0)
    );
  });

  // Filter mode and lists
  filterMode = signal<FilterMode>('gerencia');
  filterModeOptions = [
    { label: 'Gerencia', value: 'gerencia' },
    { label: 'Grupo', value: 'grupo' },
    { label: 'Agente', value: 'agente' },
  ];

  managementList = signal<FilterOption[]>([]);
  groupList = signal<FilterOption[]>([]);
  agentList = signal<FilterOption[]>([]);
  selectedFilter = signal<FilterOption | null>(null);

  currentFilterList = computed(() => {
    switch (this.filterMode()) {
      case 'gerencia':
        return this.managementList();
      case 'grupo':
        return this.groupList();
      case 'agente':
        return this.agentList();
      default:
        return [];
    }
  });

  currentFilterPlaceholder = computed(() => {
    switch (this.filterMode()) {
      case 'gerencia':
        return 'Seleccionar gerencia';
      case 'grupo':
        return 'Seleccionar grupo';
      case 'agente':
        return 'Seleccionar agente';
      default:
        return 'Seleccionar';
    }
  });

  displayedData = computed(() => {
    const filter = this.selectedFilter();
    if (!filter) return this.scheduleData();

    switch (this.filterMode()) {
      case 'gerencia':
        return this.scheduleData().filter((r) =>
          filter.ID === -1
            ? r.management_id == null
            : r.management_id === filter.ID
        );
      case 'grupo':
        return this.scheduleData().filter((r) => r.group_id === filter.ID);
      case 'agente':
        return this.scheduleData().filter(
          (r) => r.collection_id_agent === filter.ID
        );
      default:
        return this.scheduleData();
    }
  });

  dailyMetricOptions = computed(() => {
    const options: {
      label: string;
      value: CollectionScheduleDailyMetrics | 'filtered';
    }[] =
      this.dashboardData()?.dailyMetrics?.map((m) => ({
        label: this.formatDailyMetricLabel(m.accounting_date),
        value: m,
      })) ?? [];
    if (this.selectedFilter()) {
      const filterLabel = {
        gerencia: 'De la gerencia',
        grupo: 'del Grupo',
        agente: 'del Agente',
      }[this.filterMode()];
      options.unshift({ label: `Total ${filterLabel}`, value: 'filtered' });
    }
    return options;
  });

  filteredTotals = computed(() =>
    this.displayedData().reduce(
      (totals, record) => ({
        captured_accounts:
          totals.captured_accounts + (record.captured_account ? 1 : 0),
        total_budget:
          totals.total_budget +
          (record.authorized_amount > 0
            ? record.authorized_amount - (record.discount_amount || 0)
            : 0),
        totalReal_investment:
          totals.totalReal_investment +
          (record.captured_account === 1 ? record.real_inversion || 0 : 0),
      }),
      { captured_accounts: 0, total_budget: 0, totalReal_investment: 0 }
    )
  );

  selectedTotals = computed(() =>
    this.showingFilteredTotal()
      ? this.filteredTotals()
      : this.selectedDailyMetric()
  );

  readonly MIN_AUTHORIZED_AMOUNT = 1000;

  tableData = computed(() =>
    this.displayedData().map((record) => ({
      ...record,
      ...Object.fromEntries(
        this.tableColumns
          .filter((column) => column.filterType === 'date')
          .map(({ field }) => {
            const value = record[field as keyof CollectionsPlanner];
            let filterDate: Date | null = null;
            if (value != null) {
              try {
                const day = formatDate(
                  value,
                  'yyyy-MM-dd',
                  'en-US',
                  field === 'accounting_date' ? 'UTC' : undefined
                );
                filterDate = new Date(`${day}T00:00:00`);
              } catch {
                filterDate = null;
              }
            }
            return [`${field}_filter`, filterDate];
          })
      ),
    }))
  );

  revisionOptions = [
    { label: 'REVISADO', value: 1 },
    { label: 'NO REVISADO', value: 0 },
  ];
  callStatusOptions = ['LLAMADA PENDIENTE', 'NO LOCALIZABLE', 'CONTESTO'];
  currentStatusOptions = [
    'POR DEFINIR',
    'AUTORIZADO',
    'EN ESPERA',
    'CANCELADO',
  ];

  tableColumns: TableColumn[] = (
    [
      {
        field: 'loan_request_id',
        header: 'ID Solicitud',
        width: '8rem',
        filterType: 'numeric',
      },
      {
        field: 'loan_request_number',
        header: 'Folio',
        width: '10rem',
        filterType: 'text',
      },
      {
        field: 'insert_utc_datetime_stamp',
        header: 'Fecha de registro',
        width: '11rem',
        filterType: 'date',
      },
      {
        field: 'loan_request_utc_date',
        header: 'Fecha Solicitud',
        width: '10rem',
        filterType: 'date',
      },
      {
        field: 'last_change_loan_request_utc_date',
        header: 'Fecha Ult Mod Sol',
        width: '11rem',
        filterType: 'date',
      },
      {
        field: 'collection_id_agent',
        header: 'Agente',
        width: '14rem',
        filterType: 'text',
      },
      {
        field: 'customer_id',
        header: 'Cod Cliente',
        width: '8rem',
        filterType: 'numeric',
      },
      {
        field: 'customer_name',
        header: 'Nombre Cliente',
        width: '15rem',
        filterType: 'text',
      },
      {
        field: 'credit_type',
        header: 'Tipo Credito',
        width: '10rem',
        filterType: 'text',
        filterOptions: ['NUEVO', 'RENOVACION', 'REACTIVACION'].map((value) => ({
          label: value,
          value,
        })),
      },
      {
        field: 'revised_record',
        header: 'Clasificacion',
        width: '10rem',
        filterType: 'text',
        filterOptions: this.revisionOptions.map((option) => ({
          ...option,
          severity: option.value === 1 ? 'success' : 'warning',
        })),
      },
      {
        field: 'requested_amount',
        header: 'Cant Solicitada',
        width: '10rem',
        filterType: 'numeric',
      },
      {
        field: 'authorized_amount',
        header: 'Autorizado',
        width: '10rem',
        filterType: 'numeric',
      },
      {
        field: 'discount_amount',
        header: 'Descuentos',
        width: '10rem',
        filterType: 'numeric',
      },
      {
        field: 'customer_neighborhood',
        header: 'Colonia',
        width: '12rem',
        filterType: 'text',
      },
      {
        field: 'customer_county',
        header: 'Municipio',
        width: '12rem',
        filterType: 'text',
      },
      {
        field: 'primary_borrower_call_status',
        header: 'Estatus Titular',
        width: '12rem',
        filterType: 'text',
        filterOptions: this.callStatusOptions.map((value) => ({
          label: value,
          value,
          severity: this.getCallStatusSeverity(value),
        })),
      },
      {
        field: 'guarantor_call_status',
        header: 'Estatus Aval',
        width: '12rem',
        filterType: 'text',
        filterOptions: this.callStatusOptions.map((value) => ({
          label: value,
          value,
          severity: this.getCallStatusSeverity(value),
        })),
      },
      {
        field: 'current_status',
        header: 'Estatus en Planificador',
        width: '12rem',
        filterType: 'text',
        filterOptions: this.currentStatusOptions.map((value) => ({
          label: value,
          value,
          severity: this.getStatusSeverity(value),
        })),
      },
      {
        field: 'hours',
        header: 'Horarios',
        width: '15rem',
        filterType: 'text',
      },
      {
        field: 'observations',
        header: 'Observaciones',
        width: '15rem',
        filterType: 'text',
      },
      {
        field: 'captured_account',
        header: 'Cuenta Capturada',
        width: '10rem',
        filterType: 'numeric',
        filterOptions: [
          { label: 'Si', value: 1 },
          { label: 'No', value: 0 },
        ],
      },
      {
        field: 'budget',
        header: 'Presupuesto',
        width: '10rem',
        filterType: 'numeric',
      },
      {
        field: 'real_inversion',
        header: 'Inversion Real',
        width: '10rem',
        filterType: 'numeric',
      },
      {
        field: 'last_change_utc_date',
        header: 'Fecha Ult Revision',
        width: '11rem',
        filterType: 'date',
      },
      {
        field: 'modified_by',
        header: 'Modificado Por',
        width: '10rem',
        filterType: 'numeric',
      },
      {
        field: 'accounting_date',
        header: 'Fecha Contabilizacion',
        width: '10rem',
        filterType: 'date',
      },
      {
        field: 'group_name',
        header: 'Grupo',
        width: '12rem',
        filterType: 'text',
      },
      {
        field: 'management_name',
        header: 'Gerencia',
        width: '12rem',
        filterType: 'text',
      },
      {
        field: 'close_utc_datetime_stamp',
        header: 'Fecha Cierre',
        width: '10rem',
        filterType: 'date',
      },
    ] satisfies Omit<TableColumn, 'frozen' | 'originalIndex'>[]
  ).map((column, originalIndex) => ({
    ...column,
    frozen: false,
    originalIndex,
  }));

  toggleFrozen(column: TableColumn): void {
    if (this.esMovil) return;

    column.frozen = !column.frozen;
    this.tableColumns = [...this.tableColumns].sort(
      (a, b) =>
        Number(b.frozen) - Number(a.frozen) || a.originalIndex - b.originalIndex
    );
  }

  globalFilterFields = [
    ...this.tableColumns.map((c) => c.field),
    'group_id',
    'management_id',
    'collection_name_agent',
  ];

  totalCapturedAccounts = computed(
    () => this.selectedTotals()?.captured_accounts ?? 0
  );
  totalBudget = computed(() =>
    Math.abs(this.selectedTotals()?.total_budget ?? 0)
  );
  totalRealInversion = computed(
    () => this.selectedTotals()?.totalReal_investment ?? 0
  );

  ngOnInit(): void {
    if (this.hasAccess()) {
      this.loadData();
    }
  }

  private buildPayload(): CollectionsPlannerPostRequest {
    const user = getUserFromLocalStorage();
    return {
      id_user: user?.ID ?? 0,
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    };
  }

  loadData(): void {
    this.loading.set(true);
    const payload = this.buildPayload();
    this.#service.getCollectionSchedule(payload).subscribe({
      next: (dashboard) => {
        this.selectedFilter.set(null);
        this.showingFilteredTotal.set(false);
        this.tableRef()?.reset();
        this.dashboardData.set(dashboard);
        this.scheduleData.set(dashboard.records);
        this.buildFilterLists(dashboard.records);
        this.initializeSelectedDailyMetric(dashboard.dailyMetrics);
        this.loading.set(false);
      },
      error: (err: Error) => {
        this.#messageService.add({
          severity: 'error',
          summary: 'Error',
          detail: 'Ocurrio un error al recuperar los registros',
        });
        console.error({ err });
        this.loading.set(false);
      },
    });
  }

  private initializeSelectedDailyMetric(
    metrics: CollectionScheduleDailyMetrics[] | undefined
  ): void {
    if (!metrics || metrics.length === 0) {
      this.selectedDailyMetric.set(null);
      return;
    }
    const today = new Date();
    const todayDate = new Date(
      Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())
    );
    const match = metrics.find((m) =>
      this.isSameDate(m.accounting_date, todayDate)
    );
    this.selectedDailyMetric.set(match ?? metrics[0]);
  }

  private buildFilterLists(data: CollectionsPlanner[] | undefined): void {
    if (!data || !Array.isArray(data)) {
      this.managementList.set([]);
      this.groupList.set([]);
      this.agentList.set([]);
      return;
    }
    const managementMap = new Map<number, string>();
    const groupMap = new Map<number, string>();
    const agentMap = new Map<number, string>();
    let hasNullManagement = false;

    data.forEach((item) => {
      if (item.management_id == null) {
        hasNullManagement = true;
      } else if (!managementMap.has(item.management_id)) {
        managementMap.set(item.management_id, item.management_name ?? '');
      }
      if (item.group_id != null && !groupMap.has(item.group_id)) {
        groupMap.set(item.group_id, item.group_name);
      }
      if (!agentMap.has(item.collection_id_agent)) {
        agentMap.set(item.collection_id_agent, item.collection_name_agent);
      }
    });

    const managementOptions = this.toFilterOptions(managementMap);

    if (hasNullManagement) {
      managementOptions.push({ ID: -1, NOMBRE: 'SIN GERENCIA' });
    }

    this.managementList.set(managementOptions);

    this.groupList.set(this.toFilterOptions(groupMap));
    this.agentList.set(this.toFilterOptions(agentMap));
  }

  private toFilterOptions(items: Map<number, string>): FilterOption[] {
    return Array.from(items.entries())
      .map(([ID, name]) => ({ ID, NOMBRE: `${ID} - ${name}` }))
      .sort((a, b) => a.ID - b.ID);
  }

  resetFilter(): void {
    this.filterMode.set('gerencia');
    this.onFilterChange(null);
  }

  onFilterChange(filter: FilterOption | null): void {
    this.selectedFilter.set(filter);
    this.showingFilteredTotal.set(!!filter);
  }

  onDailyMetricChange(
    metric: CollectionScheduleDailyMetrics | 'filtered' | null
  ): void {
    this.showingFilteredTotal.set(metric === 'filtered');
    if (metric !== 'filtered') this.selectedDailyMetric.set(metric);
  }

  onRowSelect(record: CollectionsPlanner): void {
    const normalizedRecord: CollectionsPlanner = {
      ...record,
      revised_record: record.revised_record === 1 ? 1 : 0,
      primary_borrower_call_status:
        record.primary_borrower_call_status || 'LLAMADA PENDIENTE',
      guarantor_call_status:
        record.guarantor_call_status || 'LLAMADA PENDIENTE',
    };

    this.selectedRecord.set(normalizedRecord);
    this.buildForm(normalizedRecord);
    setTimeout(() => {
      this.editSection()?.nativeElement.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      });
    }, 100);
  }

  private buildForm(record: CollectionsPlanner): void {
    const authorizedAmount = record.authorized_amount;

    const locked = this.isRecordLocked();

    this.editForm = this.#fb.group({
      revised_record: [{ value: record.revised_record, disabled: locked }],
      primary_borrower_call_status: [
        { value: record.primary_borrower_call_status, disabled: locked },
      ],
      guarantor_call_status: [
        { value: record.guarantor_call_status, disabled: locked },
      ],
      current_status: [{ value: record.current_status, disabled: locked }],
      hours: [{ value: record.hours, disabled: locked }],
      observations: [{ value: record.observations, disabled: locked }],
      authorized_amount: [
        { value: authorizedAmount, disabled: locked },
        [Validators.required, Validators.min(this.MIN_AUTHORIZED_AMOUNT)],
      ],
    });
  }

  cancelEdit(): void {
    this.selectedRecord.set(null);
  }

  canSave(): boolean {
    return (
      !!this.selectedRecord() &&
      !this.isRecordLocked() &&
      !this.saving() &&
      (this.editForm.value.current_status === 'CANCELADO' ||
        this.editForm.valid)
    );
  }

  confirmSave(): void {
    if (!this.canSave()) return;

    const record = this.selectedRecord()!;
    const isCancel = this.editForm.value.current_status === 'CANCELADO';
    this.#confirmationService.confirm({
      message: isCancel
        ? 'Esta acción eliminará el registro de la tabla de solicitudes de forma permanente e irreversible, además el préstamo asociado cambiará a rechazado .</br>¿Está seguro de que desea continuar?'
        : '¿Está seguro de que desea guardar los cambios?',
      header: isCancel
        ? 'Confirmar eliminación permanente'
        : 'Confirmar guardado',
      acceptLabel: isCancel ? 'Sí, eliminar' : 'Sí, guardar',
      rejectLabel: 'Cancelar',
      acceptButtonStyleClass: isCancel ? 'p-button-danger' : undefined,
      accept: () => {
        if (!this.canSave() || this.selectedRecord() !== record) return;

        const formValue = this.editForm.value;
        this.saving.set(true);
        this.#service
          .updateRecord({
            loan_request_id: record.loan_request_id,
            revised_record: formValue.revised_record,
            authorized_amount: formValue.authorized_amount,
            primary_borrower_call_status:
              formValue.primary_borrower_call_status,
            guarantor_call_status: formValue.guarantor_call_status,
            current_status: formValue.current_status,
            hours: formValue.hours,
            observations: formValue.observations,
            modified_by: this.currentUser?.ID ?? 0,
          })
          .subscribe({
            next: (updated) => {
              this.scheduleData.update((list) =>
                list.map((item) =>
                  item.loan_request_id === updated.loan_request_id
                    ? updated
                    : item
                )
              );
              this.selectedRecord.set(null);
              this.saving.set(false);
              this.#messageService.add({
                severity: 'success',
                summary: 'Guardado',
                detail:
                  updated.current_status === 'CANCELADO'
                    ? 'Registro eliminado correctamente'
                    : 'Registro actualizado correctamente',
              });
            },
            error: ({ error, message }) => {
              this.saving.set(false);
              this.#messageService.add({
                severity: 'error',
                summary: 'Error',
                detail: error.error,
              });
              console.log({ error, message });
            },
          });
      },
    });
  }

  private isSameDate(
    d1: Date | string | null,
    d2: Date | string | null
  ): boolean {
    if (!d1 || !d2) return false;
    const date1 = d1 instanceof Date ? d1 : new Date(d1);
    const date2 = d2 instanceof Date ? d2 : new Date(d2);
    return (
      date1.getUTCFullYear() === date2.getUTCFullYear() &&
      date1.getUTCMonth() === date2.getUTCMonth() &&
      date1.getUTCDate() === date2.getUTCDate()
    );
  }

  private formatDailyMetricLabel(date: Date | string | null): string {
    if (!date) return 'Sin fecha definida';
    const d = date instanceof Date ? date : new Date(date);
    if (Number.isNaN(d.getTime())) return 'Sin fecha definida';
    const formatter = new Intl.DateTimeFormat('es-MX', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    });
    const parts = formatter.formatToParts(d);
    const day = parts.find((p) => p.type === 'day')?.value ?? '';
    const month = parts.find((p) => p.type === 'month')?.value ?? '';
    const year = parts.find((p) => p.type === 'year')?.value ?? '';
    return `${day} ${month} del ${year}`;
  }

  formatCurrency(value: number | null | undefined): string {
    return new Intl.NumberFormat('es-MX', {
      style: 'currency',
      currency: 'MXN',
    }).format(value || 0);
  }

  truncateText(value: string | null | undefined): string {
    if (!value) return '';
    if (value.length <= 20) return value;
    return value.substring(0, 20) + '...';
  }

  onGlobalFilter(event: Event, dt: Table): void {
    const target = event.target as HTMLInputElement;
    dt.filterGlobal(target.value, 'contains');
  }

  getStatusSeverity(
    status: string
  ): 'success' | 'warning' | 'danger' | 'info' | undefined {
    switch (status) {
      case 'AUTORIZADO':
        return 'success';
      case 'CANCELADO':
        return 'danger';
      case 'EN ESPERA':
        return 'warning';
      case 'POR DEFINIR':
        return 'info';
      default:
        return undefined;
    }
  }

  getCallStatusSeverity(status: string): 'secondary' | 'success' | undefined {
    switch (status) {
      case 'LLAMADA PENDIENTE':
        return 'secondary';
      case 'CONTESTO':
        return 'success';
      default:
        return undefined;
    }
  }

  getStatusTooltip(record: CollectionsPlanner): string {
    switch (record.current_status) {
      case 'AUTORIZADO':
        return record.captured_account === 0
          ? 'Este registro está AUTORIZADO y puede ser modificado porque su cuenta aún no ha sido capturada'
          : 'Este registro ya no puede ser modificado porque está AUTORIZADO y su cuenta ya fue capturada';
      case 'CANCELADO':
        return 'Este registro ya no puede ser modificado porque su estatus es CANCELADO';
      case 'EN ESPERA':
        return 'Este registro está en espera de revisión y puede ser modificado';
      case 'POR DEFINIR':
        return 'Este registro aún no tiene un estatus definido y puede ser modificado';
      default:
        return 'Estatus del registro';
    }
  }

  async exportAll(): Promise<void> {
    const data = this.scheduleData();
    if (data.length === 0) return;
    await this.exportRecords(data, 'completa');
  }

  async exportFiltered(table: Table): Promise<void> {
    const filtered = table.filteredValue as CollectionsPlanner[] | undefined;
    const filteredIds = filtered
      ? new Set(filtered.map((record) => record.loan_request_id))
      : null;
    const dataToExport = this.displayedData().filter(
      (record) => !filteredIds || filteredIds.has(record.loan_request_id)
    );
    if (dataToExport.length === 0) {
      this.#messageService.add({
        severity: 'warn',
        summary: 'No hay datos para exportar',
        detail:
          'Tabla vacía o filtros aplicados no coinciden con ningún registro.',
        life: 3000,
      });
      return;
    }
    await this.exportRecords(dataToExport, 'filtrada');
  }

  private async exportRecords(
    data: CollectionsPlanner[],
    scope: 'completa' | 'filtrada'
  ): Promise<void> {
    this.exporting.set(true);
    try {
      const dateStr = new Date().toISOString().split('T')[0];
      await this.#excelService.exportToExcel(
        data,
        `planificador-cobranza-${scope}_${dateStr}`
      );
    } finally {
      this.exporting.set(false);
    }
  }
}
