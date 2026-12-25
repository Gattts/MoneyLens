from enum import StrEnum


class Kind(StrEnum):
    INCOME = "income"
    EXPENSE = "expense"


class Bucket(StrEnum):
    """Grupo do orçamento 50/30/20."""

    NEEDS = "needs"
    WANTS = "wants"
    SAVINGS = "savings"


class PaymentMethod(StrEnum):
    PIX = "pix"
    DEBIT = "debit"
    CASH = "cash"
    BANK_SLIP = "bank_slip"
    TRANSFER = "transfer"
    CREDIT_CARD = "credit_card"


class InvoiceStatus(StrEnum):
    FUTURE = "future"
    OPEN = "open"
    CLOSED = "closed"  # fechou, não venceu, sem pagamento
    PAID = "paid"
    PARTIALLY_PAID = "partially_paid"
    OVERDUE = "overdue"  # venceu sem pagamento
    PAID_BEFORE_TRACKING = "paid_before_tracking"  # venceu antes de o cartão registrar pagamentos


class Thermometer(StrEnum):
    NO_DATA = "no_data"
    CONTROLLED = "controlled"
    WARNING = "warning"
    NEGATIVE = "negative"


class MatchType(StrEnum):
    """Como uma regra compara o nome do estabelecimento."""

    EXACT = "exact"
    CONTAINS = "contains"


class RuleSource(StrEnum):
    DEFAULT = "default"  # dicionário inicial
    LEARNED = "learned"  # criada pelo usuário ou aprendida ao resolver o standby


class LineStatus(StrEnum):
    """Situação de uma linha de fatura importada."""

    IDENTIFIED = "identified"  # tem categoria, ainda não virou lançamento
    PENDING = "pending"  # em standby
    IMPORTED = "imported"
    SKIPPED = "skipped"


class SkipReason(StrEnum):
    PAYMENT = "payment"
    REFUND = "refund"
    CREDIT = "credit"
    DUPLICATE = "duplicate"
    EXISTING_INSTALLMENT = "existing_installment"
    CARD_PAYMENT = "card_payment"  # pagamento da fatura do cartão visto no extrato
    OWN_TRANSFER = "own_transfer"  # entre contas do próprio titular
    INVESTMENT = "investment"  # aplicação/resgate: entram pelo líquido do período
    ALREADY_IMPORTED = "already_imported"  # veio em outro extrato do mesmo banco
    IGNORED = "ignored"  # a pessoa escolheu não lançar


class PaymentSource(StrEnum):
    """De onde veio o registro do pagamento de uma fatura."""

    MANUAL = "manual"
    CARD_INVOICE = "card_invoice"  # crédito "PAGAMENTO" na fatura seguinte
    ACCOUNT_STATEMENT = "account_statement"  # linha do extrato confirmada pela pessoa


class ImportSource(StrEnum):
    """De onde veio a importação."""

    CARD_INVOICE = "card_invoice"
    ACCOUNT_STATEMENT = "account_statement"


class LimitAlertKind(StrEnum):
    """Alerta de um teto de gasto: um marco atingido ou o aviso de que o mês vai passar do teto."""

    REACHED_50 = "reached_50"
    REACHED_90 = "reached_90"
    REACHED_100 = "reached_100"
    FORECAST = "forecast"


class NoticeKind(StrEnum):
    """Aviso do sino: lembrete de vencimento (fatura ou fixa) ou uma detecção de cobrança."""

    INVOICE_DUE_SOON = "invoice_due_soon"
    INVOICE_DUE_TODAY = "invoice_due_today"
    INVOICE_OVERDUE = "invoice_overdue"
    RECURRING_DUE_SOON = "recurring_due_soon"
    RECURRING_DUE_TODAY = "recurring_due_today"
    RECURRING_OVERDUE = "recurring_overdue"
    DUPLICATE_CHARGE = "duplicate_charge"
    PRICE_INCREASE = "price_increase"
    NEW_RECURRING = "new_recurring"
    LEFTOVER_SHORT = "leftover_short"  # vai faltar dinheiro até o próximo salário
    LEFTOVER_LOW = "leftover_low"  # vai sobrar pouco


class NoticeClosing(StrEnum):
    """Por que o aviso fechou.

    Resolvido (pagou, confirmou, apagou...), expirado (o momento ou a janela passou) ou fechado pela
    pessoa ("Não é", "Agora não").
    """

    RESOLVED = "resolved"
    EXPIRED = "expired"
    DISMISSED = "dismissed"


class DueShift(StrEnum):
    """Para onde o banco leva um vencimento que cai num fim de semana ou feriado."""

    NEXT = "next"
    PREVIOUS = "previous"


class GapFrom(StrEnum):
    """De que vencimento conta a regra "fecha N dias antes": a data da cobrança ou o dia do contrato."""

    CHARGE = "charge"
    CONTRACT = "contract"


class DateSource(StrEnum):
    """De onde veio a data da fatura: impressa no PDF, digitada no Painel ou prevista pela regra."""

    PRINTED = "printed"
    TYPED = "typed"
    PREDICTED = "predicted"


class DateField(StrEnum):
    CLOSING = "closing"
    DUE = "due"


class Palette(StrEnum):
    """Paleta escolhida pela pessoa (aparência): cobre e petróleo é o padrão."""

    COBRE = "cobre"
    LENTE = "lente"
    PB = "pb"


class ThemeMode(StrEnum):
    """Claro, escuro ou automático, que segue o aparelho."""

    CLARO = "claro"
    ESCURO = "escuro"
    AUTO = "auto"
