"""Calendário do cartão: as datas de cada fatura pela regra do período e pelas datas conhecidas.

A fatura continua identificada pelo mês em que fecha (o rótulo), mesmo quando a regra "N dias antes do
vencimento" faz o fechamento cair no mês vizinho. Cada regra vale a partir de uma fatura (`periods`), e uma
data conhecida (impressa num PDF ou digitada no Painel) substitui a prevista da própria fatura (`known`).
"""

from collections.abc import Mapping
from dataclasses import dataclass, field
from datetime import date, timedelta

from financeiro.domain.business_days import next_business_day, previous_business_day
from financeiro.domain.cards import status_on
from financeiro.domain.enums import DateField, DateSource, DueShift, GapFrom, InvoiceStatus
from financeiro.domain.months import add_months, clamp_day, first_day

MIN_MONTH = date(2000, 1, 1)  # início do primeiro período de regra de todo cartão


@dataclass(frozen=True)
class CardRule:
    """Como o cartão fecha e vence.

    - `due_day` e `due_offset`: o vencimento do contrato é o dia `due_day` do mês da fatura (0) ou do
      seguinte (1);
    - `due_shift`: num fim de semana ou feriado, o banco cobra no dia útil seguinte ou no anterior;
    - o fechamento é num dia fixo do mês da fatura (`closing_day`) ou `closing_gap` dias antes do vencimento,
      contados da cobrança ou do contrato (`gap_from`).
    """

    due_day: int
    due_offset: int
    due_shift: DueShift = DueShift.NEXT
    closing_day: int | None = None
    closing_gap: int | None = None
    gap_from: GapFrom | None = None

    @classmethod
    def registered(cls, closing_day: int, due_day: int) -> "CardRule":
        """A regra do cadastro: vence no mês da fatura se o dia de vencimento vem depois do fechamento."""
        return cls(due_day=due_day, due_offset=0 if due_day > closing_day else 1, closing_day=closing_day)


@dataclass(frozen=True)
class KnownDate:
    day: date  # como o banco mostra (o vencimento pode cair num fim de semana)
    source: DateSource  # PRINTED ou TYPED


@dataclass(frozen=True)
class CardCalendar:
    periods: tuple[
        tuple[date, CardRule], ...
    ]  # (fatura de início, regra), em ordem; a 1ª começa em MIN_MONTH
    known: Mapping[tuple[date, DateField], KnownDate] = field(default_factory=dict)

    @classmethod
    def from_days(cls, closing_day: int, due_day: int) -> "CardCalendar":
        return cls(periods=((MIN_MONTH, CardRule.registered(closing_day, due_day)),))

    def rule_for(self, invoice_month: date) -> CardRule:
        rule = self.periods[0][1]
        for start, candidate in self.periods:
            if start > invoice_month:
                break
            rule = candidate
        return rule

    def contract_due(self, invoice_month: date) -> date:
        """O vencimento do contrato: decide o mês de pagamento, mesmo quando o banco cobra em outro dia."""
        rule = self.rule_for(invoice_month)
        return clamp_day(add_months(invoice_month, rule.due_offset), rule.due_day)

    def predicted_charge(self, invoice_month: date) -> date:
        contract = self.contract_due(invoice_month)
        if self.rule_for(invoice_month).due_shift is DueShift.PREVIOUS:
            return previous_business_day(contract)
        return next_business_day(contract)

    def predicted_closing(self, invoice_month: date) -> date:
        rule = self.rule_for(invoice_month)
        if rule.closing_day is not None:
            return clamp_day(invoice_month, rule.closing_day)
        gap = rule.closing_gap or 0
        if rule.gap_from is GapFrom.CHARGE:
            return self.predicted_charge(invoice_month) - timedelta(days=gap)
        return self.contract_due(invoice_month) - timedelta(days=gap)

    def closing(self, invoice_month: date) -> date:
        known = self.known.get((invoice_month, DateField.CLOSING))
        return known.day if known else self.predicted_closing(invoice_month)

    def closing_source(self, invoice_month: date) -> DateSource:
        known = self.known.get((invoice_month, DateField.CLOSING))
        return known.source if known else DateSource.PREDICTED

    def charge_date(self, invoice_month: date) -> date:
        """O dia em que o banco cobra: o vencimento conhecido (no dia útil seguinte) ou o previsto."""
        known = self.known.get((invoice_month, DateField.DUE))
        return next_business_day(known.day) if known else self.predicted_charge(invoice_month)

    def shown_due(self, invoice_month: date) -> date:
        """O vencimento como o banco mostra: o conhecido, ou o do contrato (pode cair num fim de semana).

        No cartão em que o banco cobra no dia útil anterior, a previsão é a própria cobrança: o app só aprende
        essa regra com vencimentos mostrados antes do fim de semana.
        """
        known = self.known.get((invoice_month, DateField.DUE))
        if known:
            return known.day
        if self.rule_for(invoice_month).due_shift is DueShift.PREVIOUS:
            return self.predicted_charge(invoice_month)
        return self.contract_due(invoice_month)

    def due_source(self, invoice_month: date) -> DateSource:
        known = self.known.get((invoice_month, DateField.DUE))
        return known.source if known else DateSource.PREDICTED

    def payment_month_of(self, invoice_month: date) -> date:
        return first_day(self.contract_due(invoice_month))

    def period(self, invoice_month: date) -> tuple[date, date]:
        """Compras da fatura: do fechamento anterior (inclusivo) ao desta (exclusivo)."""
        return self.closing(add_months(invoice_month, -1)), self.closing(invoice_month)

    def invoice_of(self, day: date, chosen: date | None = None) -> date:
        """A fatura de uma compra: a escolhida (a em que o banco cobrou, se não a da data) ou a da data."""
        return chosen if chosen is not None else self.invoice_month_for(day)

    def choice_for(self, day: date, target: date | None) -> date | None:
        """O que gravar como fatura escolhida da compra do dia: nada quando ela é a da própria data."""
        return None if target is None or target == self.invoice_month_for(day) else target

    def invoice_month_for(self, day: date) -> date:
        """A fatura em que cai uma compra do dia: o fechamento pode cair fora do mês do rótulo."""
        month = first_day(day)
        while day >= self.closing(month):
            month = add_months(month, 1)
        while day < self.closing(add_months(month, -1)):
            month = add_months(month, -1)
        return month

    def due_invoice_months(self, month: date) -> list[date]:
        """As faturas que vencem no mês, pelo contrato, a mais recente primeiro.

        Normalmente uma; uma troca de regra pode deixar um mês sem nenhuma, ou com duas.
        """
        target = first_day(month)
        candidates = (add_months(target, -back) for back in range(3))
        return [candidate for candidate in candidates if self.payment_month_of(candidate) == target]

    def due_invoice_month(self, month: date) -> date | None:
        """A fatura mais recente que vence no mês; com uma troca de regra, um mês pode ficar sem."""
        months = self.due_invoice_months(month)
        return months[0] if months else None

    def invoice_month_due_on(self, day: date) -> date:
        """A fatura mais recente que já venceu em `day`, pelo contrato ou pela cobrança (o que vier antes)."""
        month = add_months(first_day(day), 2)
        while min(self.contract_due(month), self.charge_date(month)) > day:
            month = add_months(month, -1)
        return month

    def printed_invoice_month(self, day: date) -> date:
        """A fatura de um vencimento impresso: a de cobrança prevista mais perto dele (no empate, a anterior).

        Um vencimento um pouco antes do previsto continua sendo da sua fatura, e não da que venceu no mês
        anterior.
        """
        due = self.invoice_month_due_on(day)
        later = add_months(due, 1)
        if abs(self.charge_date(later) - day) < abs(self.charge_date(due) - day):
            return later
        return due

    def status(
        self, invoice_month: date, today: date, *, total_cents: int, paid_cents: int, tracked_since: date
    ) -> InvoiceStatus:
        start, end = self.period(invoice_month)
        return status_on(
            start,
            end,
            self.charge_date(invoice_month),
            today,
            total_cents=total_cents,
            paid_cents=paid_cents,
            tracked_since=tracked_since,
        )

    def open_invoice_start(self, today: date) -> date:
        """Primeira data de compra da fatura aberta hoje (dali em diante tudo ocupa o limite)."""
        return self.period(self.invoice_month_for(today))[0]

    def tracked_closed_months(self, today: date, tracked_since: date) -> list[date]:
        """Faturas já fechadas cobradas a partir do marco: o que falta pagar nelas ocupa o limite."""
        months: list[date] = []
        month = add_months(self.invoice_month_for(today), -1)
        while self.charge_date(month) >= tracked_since:
            months.append(month)
            month = add_months(month, -1)
        return months[::-1]
