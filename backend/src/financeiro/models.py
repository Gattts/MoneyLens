"""Tabelas do banco. Valores monetários sempre em centavos (inteiros)."""

import datetime as dt
from enum import StrEnum
from typing import Any

from sqlalchemy import (
    JSON,
    BigInteger,
    CheckConstraint,
    DateTime,
    Enum,
    ForeignKey,
    LargeBinary,
    MetaData,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, object_session, relationship

from financeiro.domain import cash
from financeiro.domain.calendar import MIN_MONTH, CardCalendar, CardRule, KnownDate
from financeiro.domain.enums import (
    Bucket,
    DateField,
    DateSource,
    DueShift,
    GapFrom,
    ImportSource,
    Kind,
    LimitAlertKind,
    LineStatus,
    MatchType,
    NoticeClosing,
    NoticeKind,
    Palette,
    PaymentMethod,
    PaymentSource,
    RuleSource,
    SkipReason,
    ThemeMode,
)

NAMING_CONVENTION = {
    "ix": "ix_%(column_0_label)s",
    "uq": "uq_%(table_name)s_%(column_0_N_name)s",
    "ck": "ck_%(table_name)s_%(constraint_name)s",
    "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
    "pk": "pk_%(table_name)s",
}

BUCKET_MATCHES_KIND = "(kind = 'income' AND bucket IS NULL) OR (kind = 'expense' AND bucket IS NOT NULL)"
CARD_MATCHES_PAYMENT = (
    "(payment_method = 'credit_card' AND card_id IS NOT NULL) "
    "OR (payment_method != 'credit_card' AND card_id IS NULL)"
)


def str_enum(enum_cls: type[StrEnum], name: str, length: int = 16) -> Enum:
    """Enum guardado como texto (o valor, não o nome) com CHECK no banco."""
    return Enum(
        enum_cls,
        name=name,
        native_enum=False,
        create_constraint=True,
        validate_strings=True,
        length=length,
        values_callable=lambda members: [member.value for member in members],
    )


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention=NAMING_CONVENTION)


class CreatedAtMixin:
    created_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(primary_key=True)
    username: Mapped[str] = mapped_column(String(50), unique=True)
    # Decide se dois nomes são o mesmo usuário (domain/usernames.py): sem acentos, minúsculas, sem espaços.
    username_key: Mapped[str] = mapped_column(String(50), unique=True)
    is_admin: Mapped[bool] = mapped_column(default=False)
    invite_code_hash: Mapped[str | None] = mapped_column(String(255))
    invite_expires_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))
    # Nulo enquanto a pessoa não fizer o primeiro acesso.
    activated_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))
    password_hash: Mapped[str] = mapped_column(String(255))
    # Incrementado ao trocar a senha: invalida todos os cookies de sessão emitidos antes.
    session_version: Mapped[int] = mapped_column(default=1)
    # Aparência da pessoa, igual em todos os aparelhos; o padrão também no banco, para as contas antigas.
    palette: Mapped[Palette] = mapped_column(
        str_enum(Palette, "palette"), default=Palette.COBRE, server_default=Palette.COBRE.value
    )
    theme_mode: Mapped[ThemeMode] = mapped_column(
        str_enum(ThemeMode, "theme_mode", length=8),
        default=ThemeMode.AUTO,
        server_default=ThemeMode.AUTO.value,
    )


class Category(CreatedAtMixin, Base):
    __tablename__ = "categories"
    __table_args__ = (
        UniqueConstraint("user_id", "name"),
        CheckConstraint(
            "(kind = 'income' AND default_bucket IS NULL) "
            "OR (kind = 'expense' AND default_bucket IS NOT NULL)",
            name="bucket_matches_kind",
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(60))
    icon: Mapped[str] = mapped_column(String(16), default="")
    description: Mapped[str] = mapped_column(String(300), default="")
    kind: Mapped[Kind] = mapped_column(str_enum(Kind, "kind"))
    default_bucket: Mapped[Bucket | None] = mapped_column(str_enum(Bucket, "default_bucket"))
    archived: Mapped[bool] = mapped_column(default=False)


class CreditCard(CreatedAtMixin, Base):
    __tablename__ = "credit_cards"
    __table_args__ = (
        UniqueConstraint("user_id", "name"),
        CheckConstraint("limit_cents >= 0", name="limit_not_negative"),
        CheckConstraint("closing_day BETWEEN 1 AND 31", name="closing_day_range"),
        CheckConstraint("due_day BETWEEN 1 AND 31", name="due_day_range"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(60))
    limit_cents: Mapped[int] = mapped_column(BigInteger)
    closing_day: Mapped[int]
    due_day: Mapped[int]
    archived: Mapped[bool] = mapped_column(default=False)
    # Faturas que venceram antes desta data contam como pagas: o app ainda não registrava pagamentos.
    payments_since: Mapped[dt.date] = mapped_column(default=dt.date.today)
    # Senha do PDF da fatura, cifrada (services/secret_box.py); nula quando não há senha salva.
    invoice_password_encrypted: Mapped[str | None] = mapped_column(String(255))
    # A fatura é paga pela dona do cartão; a pessoa só manda a parte dela.
    paid_by_other: Mapped[bool] = mapped_column(default=False)
    # Fatura em que começam os dias editados no cadastro: as datas de faturas anteriores não ensinam.
    new_days_from: Mapped[dt.date | None] = mapped_column(default=None)
    invoice_dates: Mapped[list["InvoiceDate"]] = relationship(
        lazy="selectin", cascade="all, delete-orphan", passive_deletes=True
    )
    rule_periods: Mapped[list["CardRulePeriod"]] = relationship(
        lazy="selectin",
        cascade="all, delete-orphan",
        passive_deletes=True,
        order_by="CardRulePeriod.from_month",
    )

    @property
    def calendar(self) -> CardCalendar:
        """As datas das faturas: os períodos de regra (sem nenhum, os dias do cadastro) e as datas aplicadas.

        Nas datas de uma fatura, a impressa vale mais que a digitada.
        """
        rows = sorted(self.rule_periods, key=lambda period: period.from_month)
        periods = tuple((period.from_month, period.rule) for period in rows)
        if not periods:
            periods = ((MIN_MONTH, CardRule.registered(self.closing_day, self.due_day)),)
        known: dict[tuple[dt.date, DateField], KnownDate] = {}
        for row in sorted(self.invoice_dates, key=lambda row: row.source is DateSource.PRINTED):
            if row.applied:
                known[(row.invoice_month, row.field)] = KnownDate(row.day, row.source)
        return CardCalendar(periods=periods, known=known)


class Goal(CreatedAtMixin, Base):
    __tablename__ = "goals"
    __table_args__ = (
        CheckConstraint("target_cents > 0", name="target_positive"),
        UniqueConstraint("user_id", "name"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(80))
    icon: Mapped[str] = mapped_column(String(16), default="")
    target_cents: Mapped[int] = mapped_column(BigInteger)
    target_date: Mapped[dt.date | None]
    archived: Mapped[bool] = mapped_column(default=False)


class RecurringRule(CreatedAtMixin, Base):
    __tablename__ = "recurring_rules"
    __table_args__ = (
        CheckConstraint("amount_cents > 0", name="amount_positive"),
        CheckConstraint("day_of_month BETWEEN 1 AND 31", name="day_range"),
        CheckConstraint("end_month IS NULL OR end_month >= start_month", name="end_after_start"),
        CheckConstraint(BUCKET_MATCHES_KIND, name="bucket_matches_kind"),
        CheckConstraint(CARD_MATCHES_PAYMENT, name="card_matches_payment"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    description: Mapped[str] = mapped_column(String(120))
    kind: Mapped[Kind] = mapped_column(str_enum(Kind, "kind"))
    amount_cents: Mapped[int] = mapped_column(BigInteger)
    category_id: Mapped[int] = mapped_column(ForeignKey("categories.id", ondelete="RESTRICT"))
    bucket: Mapped[Bucket | None] = mapped_column(str_enum(Bucket, "bucket"))
    day_of_month: Mapped[int]
    payment_method: Mapped[PaymentMethod] = mapped_column(str_enum(PaymentMethod, "payment_method"))
    card_id: Mapped[int | None] = mapped_column(ForeignKey("credit_cards.id", ondelete="RESTRICT"))
    start_month: Mapped[dt.date]
    end_month: Mapped[dt.date | None]
    notes: Mapped[str] = mapped_column(String(500), default="")
    card: Mapped["CreditCard | None"] = relationship(lazy="joined")

    def payment_month_on(self, day: dt.date) -> dt.date:
        """Mês em que a ocorrência do dia `day` é paga (no cartão, o mês em que a fatura vence)."""
        return cash.payment_month(day, self.kind, self.payment_method, _card_calendar(self))


class Transaction(CreatedAtMixin, Base):
    __tablename__ = "transactions"
    __table_args__ = (
        CheckConstraint("amount_cents > 0", name="amount_positive"),
        CheckConstraint(BUCKET_MATCHES_KIND, name="bucket_matches_kind"),
        CheckConstraint(CARD_MATCHES_PAYMENT, name="card_matches_payment"),
        CheckConstraint("goal_id IS NULL OR bucket = 'savings'", name="goal_only_on_savings"),
        CheckConstraint(
            "(installment_group IS NULL AND installment_number IS NULL AND installment_total IS NULL) "
            "OR (installment_group IS NOT NULL AND installment_number BETWEEN 1 AND installment_total)",
            name="installment_consistency",
        ),
        CheckConstraint("recurring_rule_id IS NULL OR recurrence_month IS NOT NULL", name="recurrence_month"),
        CheckConstraint("invoice_month IS NULL OR card_id IS NOT NULL", name="invoice_only_on_card"),
        CheckConstraint(
            "invoice_import_id IS NULL OR invoice_month IS NOT NULL", name="invoice_import_has_month"
        ),
        # Confirmar a mesma fixa duas vezes no mesmo mês (ex.: clique duplo) é barrado pelo banco.
        UniqueConstraint("recurring_rule_id", "recurrence_month"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    description: Mapped[str] = mapped_column(String(120))
    kind: Mapped[Kind] = mapped_column(str_enum(Kind, "kind"))
    amount_cents: Mapped[int] = mapped_column(BigInteger)
    date: Mapped[dt.date] = mapped_column(index=True)
    category_id: Mapped[int] = mapped_column(ForeignKey("categories.id", ondelete="RESTRICT"), index=True)
    bucket: Mapped[Bucket | None] = mapped_column(str_enum(Bucket, "bucket"))
    payment_method: Mapped[PaymentMethod] = mapped_column(str_enum(PaymentMethod, "payment_method"))
    card_id: Mapped[int | None] = mapped_column(
        ForeignKey("credit_cards.id", ondelete="RESTRICT"), index=True
    )
    goal_id: Mapped[int | None] = mapped_column(ForeignKey("goals.id", ondelete="SET NULL"), index=True)
    notes: Mapped[str] = mapped_column(String(500), default="")
    installment_group: Mapped[str | None] = mapped_column(String(32), index=True)
    installment_number: Mapped[int | None]
    installment_total: Mapped[int | None]
    recurring_rule_id: Mapped[int | None] = mapped_column(
        ForeignKey("recurring_rules.id", ondelete="SET NULL")
    )
    recurrence_month: Mapped[dt.date | None]
    # A fatura em que o banco cobrou a compra, quando não foi a da data (ex.: lançada depois do fechamento).
    # Nula: a fatura vem da data. Só se grava o que difere da fatura da data (`CardCalendar.choice_for`).
    invoice_month: Mapped[dt.date | None] = mapped_column(default=None)
    # A importação que pôs a compra nessa fatura: desfazer a importação devolve a compra à fatura da data.
    invoice_import_id: Mapped[int | None] = mapped_column(
        ForeignKey("invoice_imports.id", ondelete="SET NULL"), default=None
    )
    card: Mapped["CreditCard | None"] = relationship(lazy="joined")

    @property
    def payment_month(self) -> dt.date:
        """Mês em que o dinheiro sai da conta (no cartão, o mês em que a fatura vence)."""
        return cash.payment_month(
            self.date, self.kind, self.payment_method, _card_calendar(self), self.invoice_month
        )

    @property
    def payment_date(self) -> dt.date | None:
        """Dia em que vence a fatura que paga a compra, como o banco mostra (só na despesa no cartão)."""
        return cash.payment_date(
            self.date, self.kind, self.payment_method, _card_calendar(self), self.invoice_month
        )


class BudgetSettings(Base):
    """Divisão da renda entre os grupos do orçamento, uma linha por usuário."""

    __tablename__ = "budget_settings"
    __table_args__ = (
        CheckConstraint("needs_pct + wants_pct + savings_pct = 100", name="sum_100"),
        CheckConstraint(
            "needs_pct BETWEEN 0 AND 100 AND wants_pct BETWEEN 0 AND 100 AND savings_pct BETWEEN 0 AND 100",
            name="pct_range",
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), unique=True)
    needs_pct: Mapped[int] = mapped_column(default=50)
    wants_pct: Mapped[int] = mapped_column(default=30)
    savings_pct: Mapped[int] = mapped_column(default=20)


class CategoryRule(CreatedAtMixin, Base):
    """Reconhece a categoria de uma linha importada pelo nome normalizado do estabelecimento ou da pessoa.

    O tipo é o da categoria: entradas só casam com regras de receita, e saídas com as de despesa.
    """

    __tablename__ = "category_rules"
    __table_args__ = (UniqueConstraint("user_id", "kind", "match_type", "pattern"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    pattern: Mapped[str] = mapped_column(String(80))
    match_type: Mapped[MatchType] = mapped_column(str_enum(MatchType, "match_type"))
    category_id: Mapped[int] = mapped_column(ForeignKey("categories.id", ondelete="CASCADE"), index=True)
    kind: Mapped[Kind] = mapped_column(str_enum(Kind, "kind"))
    source: Mapped[RuleSource] = mapped_column(str_enum(RuleSource, "rule_source"))


class InvoiceImport(CreatedAtMixin, Base):
    """Uma fatura de cartão ou um extrato de conta lido de um PDF.

    A mesma fatura (cartão + vencimento) e o mesmo extrato (banco + período) não entram duas vezes.
    """

    __tablename__ = "invoice_imports"
    __table_args__ = (
        CheckConstraint(
            "(source = 'card_invoice' AND card_id IS NOT NULL AND due_date IS NOT NULL "
            "AND period_start IS NULL) OR (source = 'account_statement' AND card_id IS NULL "
            "AND period_start IS NOT NULL AND period_end IS NOT NULL)",
            name="source_matches_fields",
        ),
        UniqueConstraint("card_id", "due_date"),
        UniqueConstraint("user_id", "bank", "period_start", "period_end"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    source: Mapped[ImportSource] = mapped_column(
        str_enum(ImportSource, "import_source", length=24), default=ImportSource.CARD_INVOICE
    )
    card_id: Mapped[int | None] = mapped_column(
        ForeignKey("credit_cards.id", ondelete="RESTRICT"), index=True
    )
    bank: Mapped[str] = mapped_column(String(16))
    due_date: Mapped[dt.date | None]
    period_start: Mapped[dt.date | None]
    period_end: Mapped[dt.date | None]
    total_cents: Mapped[int] = mapped_column(BigInteger)
    confirmed_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))


class InvoiceDate(CreatedAtMixin, Base):
    """Fechamento ou vencimento de uma fatura, impresso no PDF de uma importação ou digitado no Painel.

    - `applied`: vale para a própria fatura (chegou antes de ela fechar, ou de vencer, no caso do vencimento);
      a que chegou depois só ensina, e a fatura fica como estava;
    - `hit`: a previsão acertava esta data quando ela foi gravada;
    - `teaches`: entra no aprendizado da regra (mudar os dias do cartão desliga as antigas).
    """

    __tablename__ = "invoice_dates"
    __table_args__ = (
        UniqueConstraint("card_id", "invoice_month", "field", "source"),
        CheckConstraint("source IN ('printed', 'typed')", name="known_source"),
        CheckConstraint("(source = 'printed') = (import_id IS NOT NULL)", name="import_matches_source"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    card_id: Mapped[int] = mapped_column(ForeignKey("credit_cards.id", ondelete="CASCADE"), index=True)
    invoice_month: Mapped[dt.date]  # mês em que a fatura fecha (o rótulo)
    field: Mapped[DateField] = mapped_column(str_enum(DateField, "invoice_date_field"))
    source: Mapped[DateSource] = mapped_column(str_enum(DateSource, "date_source"))
    day: Mapped[dt.date]  # como o banco mostra (o vencimento pode cair num fim de semana)
    applied: Mapped[bool]
    hit: Mapped[bool]
    teaches: Mapped[bool] = mapped_column(default=True)
    import_id: Mapped[int | None] = mapped_column(
        ForeignKey("invoice_imports.id", ondelete="CASCADE"), index=True
    )
    recorded_on: Mapped[dt.date]


class CardRulePeriod(CreatedAtMixin, Base):
    """A regra do cartão a partir de uma fatura: a do cadastro ou uma aprendida com as datas conferidas."""

    __tablename__ = "card_rule_periods"
    __table_args__ = (
        UniqueConstraint("card_id", "from_month"),
        CheckConstraint("due_day BETWEEN 1 AND 31", name="due_day_range"),
        CheckConstraint("due_offset IN (0, 1)", name="due_offset_range"),
        CheckConstraint("closing_day BETWEEN 1 AND 31", name="closing_day_range"),
        CheckConstraint("closing_gap BETWEEN 1 AND 20", name="closing_gap_range"),
        CheckConstraint("(closing_day IS NULL) != (closing_gap IS NULL)", name="one_closing"),
        CheckConstraint("(gap_from IS NULL) = (closing_gap IS NULL)", name="gap_from_matches"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    card_id: Mapped[int] = mapped_column(ForeignKey("credit_cards.id", ondelete="CASCADE"), index=True)
    from_month: Mapped[dt.date]
    due_day: Mapped[int]
    due_offset: Mapped[int]
    due_shift: Mapped[DueShift] = mapped_column(str_enum(DueShift, "due_shift"))
    closing_day: Mapped[int | None]
    closing_gap: Mapped[int | None]
    gap_from: Mapped[GapFrom | None] = mapped_column(str_enum(GapFrom, "gap_from"))
    learned: Mapped[bool]
    hits: Mapped[int] = mapped_column(default=0)

    @property
    def rule(self) -> CardRule:
        return CardRule(
            due_day=self.due_day,
            due_offset=self.due_offset,
            due_shift=self.due_shift,
            closing_day=self.closing_day,
            closing_gap=self.closing_gap,
            gap_from=self.gap_from,
        )


class InvoiceLine(Base):
    """Uma linha da fatura: identificada, em standby (pending), importada ou fora da importação."""

    __tablename__ = "invoice_lines"
    __table_args__ = (
        CheckConstraint("amount_cents > 0", name="amount_positive"),
        CheckConstraint(
            "(status = 'skipped') = (skip_reason IS NOT NULL)", name="skip_reason_matches_status"
        ),
        CheckConstraint(
            "status NOT IN ('identified', 'imported') OR category_id IS NOT NULL",
            name="category_when_identified",
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    import_id: Mapped[int] = mapped_column(ForeignKey("invoice_imports.id", ondelete="CASCADE"), index=True)
    position: Mapped[int]
    date: Mapped[dt.date]
    description: Mapped[str] = mapped_column(String(200))
    merchant_key: Mapped[str] = mapped_column(String(200), index=True)
    amount_cents: Mapped[int] = mapped_column(BigInteger)
    is_credit: Mapped[bool]
    installment_number: Mapped[int | None]
    installment_total: Mapped[int | None]
    payment_method: Mapped[PaymentMethod | None] = mapped_column(str_enum(PaymentMethod, "payment_method"))
    status: Mapped[LineStatus] = mapped_column(str_enum(LineStatus, "line_status"))
    skip_reason: Mapped[SkipReason | None] = mapped_column(str_enum(SkipReason, "skip_reason", length=24))
    category_id: Mapped[int | None] = mapped_column(
        ForeignKey("categories.id", ondelete="RESTRICT"), index=True
    )
    rule_id: Mapped[int | None] = mapped_column(ForeignKey("category_rules.id", ondelete="SET NULL"))
    transaction_id: Mapped[int | None] = mapped_column(
        ForeignKey("transactions.id", ondelete="SET NULL"), unique=True
    )
    # Grupo das parcelas futuras que esta linha criou; o "desfazer importação" apaga o grupo inteiro.
    created_installment_group: Mapped[str | None] = mapped_column(String(32))
    # O pagamento de fatura feito à mão que esta linha do extrato repete (cada um cobre uma linha só, de
    # qualquer extrato). `use_alter` porque os pagamentos também apontam para as linhas.
    manual_payment_id: Mapped[int | None] = mapped_column(
        ForeignKey("card_payments.id", ondelete="SET NULL", use_alter=True), unique=True
    )
    # Na fatura de cartão, a compra lançada à mão que esta linha parece repetir (possível duplicado): a de
    # data mais próxima. Na confirmação ela vai para a fatura importada (veja `confirm_import`).
    duplicate_of_id: Mapped[int | None] = mapped_column(ForeignKey("transactions.id", ondelete="SET NULL"))


class CardPayment(CreatedAtMixin, Base):
    """Pagamento (inteiro ou em parte) de uma fatura. Não é lançamento: as compras já são as despesas."""

    __tablename__ = "card_payments"
    __table_args__ = (
        CheckConstraint("amount_cents > 0", name="amount_positive"),
        CheckConstraint("(source = 'manual') = (line_id IS NULL)", name="line_matches_source"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    card_id: Mapped[int] = mapped_column(ForeignKey("credit_cards.id", ondelete="RESTRICT"), index=True)
    invoice_month: Mapped[dt.date]  # mês em que a fatura fecha
    paid_on: Mapped[dt.date]
    amount_cents: Mapped[int] = mapped_column(BigInteger)
    source: Mapped[PaymentSource] = mapped_column(str_enum(PaymentSource, "payment_source", length=24))
    # Linha da importação de onde veio (fatura seguinte ou extrato); desfazer a importação apaga o pagamento.
    line_id: Mapped[int | None] = mapped_column(
        ForeignKey("invoice_lines.id", ondelete="CASCADE"), unique=True
    )


class AccountBalance(CreatedAtMixin, Base):
    """Saldo em conta informado pela pessoa: o que havia no fim do dia `as_of`.

    Guarda o histórico; vale o último informado (maior `created_at`, depois maior `id`), qualquer que seja a
    data dele.
    """

    __tablename__ = "account_balances"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    amount_cents: Mapped[int] = mapped_column(BigInteger)  # pode ser negativo (cheque especial) ou zero
    as_of: Mapped[dt.date]
    # O maior id de lançamento e de pagamento da pessoa quando ela informou o saldo do próprio dia: o que tem
    # id maior foi registrado depois (os ids só crescem; a hora de criação no SQLite só tem segundos). Nulos
    # no saldo de um dia que já tinha acabado: tudo daquele dia já está nele.
    last_transaction_id: Mapped[int | None]
    last_payment_id: Mapped[int | None]


class ForecastModel(Base):
    """Modelo de previsão de um usuário (ONNX), treinado na máquina de quem roda `financeiro treinar`.

    Os pesos são aprendidos com os dados financeiros da pessoa: ficam só no banco, nunca no repositório.
    """

    __tablename__ = "forecast_models"
    __table_args__ = (UniqueConstraint("user_id", "version"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    version: Mapped[int]
    trained_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    trained_until: Mapped[dt.date]  # último mês fechado usado no treino
    feature_version: Mapped[int]
    metrics: Mapped[str] = mapped_column(Text)  # JSON
    onnx: Mapped[bytes] = mapped_column(LargeBinary)


class SpendingLimit(CreatedAtMixin, Base):
    """Teto mensal de gasto de uma categoria de despesa: valor fixo ou porcentagem da renda prevista do mês.

    Vale todo mês até a pessoa mudar. O teto por porcentagem vira valor a cada mês (e muda se a renda mudar).
    """

    __tablename__ = "spending_limits"
    __table_args__ = (
        UniqueConstraint("user_id", "category_id"),
        CheckConstraint("amount_cents > 0", name="amount_positive"),
        CheckConstraint("income_percent BETWEEN 1 AND 100", name="income_percent_range"),
        CheckConstraint(
            "(amount_cents IS NULL) <> (income_percent IS NULL)", name="amount_or_income_percent"
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    category_id: Mapped[int] = mapped_column(ForeignKey("categories.id", ondelete="CASCADE"), index=True)
    amount_cents: Mapped[int | None] = mapped_column(BigInteger)  # teto em valor fixo
    income_percent: Mapped[int | None]  # ou teto em % da renda prevista do mês (1 a 100)
    updated_at: Mapped[dt.datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )


class LimitAlert(CreatedAtMixin, Base):
    """Alerta de um teto num mês. Cada tipo existe uma vez só por teto e mês (não repete)."""

    __tablename__ = "limit_alerts"
    __table_args__ = (UniqueConstraint("limit_id", "month", "kind"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    limit_id: Mapped[int] = mapped_column(ForeignKey("spending_limits.id", ondelete="CASCADE"), index=True)
    month: Mapped[dt.date]  # primeiro dia do mês
    kind: Mapped[LimitAlertKind] = mapped_column(str_enum(LimitAlertKind, "limit_alert_kind"))
    spent_cents: Mapped[int] = mapped_column(BigInteger)  # no momento do alerta
    limit_cents: Mapped[int] = mapped_column(BigInteger)
    forecast_cents: Mapped[int | None] = mapped_column(BigInteger)  # só no aviso "vai estourar"
    silent: Mapped[bool] = mapped_column(default=False)  # registrado sem avisar (pulo de marcos)
    read_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))


class Notice(CreatedAtMixin, Base):
    """Aviso do sino, um por chave e usuário.

    Fecha sozinho quando deixa de valer e volta se voltar a valer, salvo se a pessoa o fechou
    (`closed_reason`).
    """

    __tablename__ = "notices"
    __table_args__ = (UniqueConstraint("user_id", "key"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    kind: Mapped[NoticeKind] = mapped_column(str_enum(NoticeKind, "notice_kind", length=24))
    key: Mapped[str] = mapped_column(String(200))
    data: Mapped[dict[str, Any]] = mapped_column(JSON)  # o que o texto e as ações precisam (NoticeData)
    read_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))
    closed_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True))
    closed_reason: Mapped[NoticeClosing | None] = mapped_column(str_enum(NoticeClosing, "notice_closing"))


def _card_calendar(owner: "Transaction | RecurringRule") -> CardCalendar | None:
    """O calendário do cartão de `owner`, pelo `card_id` atual.

    A relação `card` carregada fica velha se o `card_id` muda depois (editar o cartão ou trocar Pix por
    cartão): aí o cartão certo vem da sessão (do mapa de identidade, sem consulta, se já carregado).
    """
    if owner.card_id is None:
        return None
    card = owner.card
    if card is None or card.id != owner.card_id:
        session = object_session(owner)
        card = session.get(CreditCard, owner.card_id) if session is not None else None
    return card.calendar if card is not None else None
