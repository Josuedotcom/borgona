from typing import Any, Literal, Optional

from pydantic import BaseModel, Field


class LoginIn(BaseModel):
    pin: str = Field(..., min_length=1)


class SettingsIn(BaseModel):
    couple: str = Field(..., min_length=1)
    date: str = ""
    time: str = "16:00"
    venue: str = ""
    currency: Literal["COP", "USD", "EUR"] = "COP"
    estimatedGuests: int = Field(120, ge=1, le=1000)
    budgetTotal: float = Field(0, ge=0)
    roomWidth: float = Field(26, ge=8, le=80)
    roomHeight: float = Field(18, ge=8, le=80)
    notes: str = ""


class GuestIn(BaseModel):
    name: str = Field(..., min_length=1)
    partySize: int = Field(1, ge=1, le=20)
    group: str = "Familia Novia"
    origin: str = ""
    phase: str = "150"
    city: str = ""
    relation: str = ""
    rsvp: Literal["pendiente", "confirmado", "declinado"] = "pendiente"
    diet: str = "Estándar"
    phone: str = ""
    notes: str = ""
    tableId: Optional[str] = None


class TableIn(BaseModel):
    name: str = Field(..., min_length=1)
    shape: Literal["round", "rect", "sweetheart"] = "round"
    capacity: int = Field(10, ge=1, le=30)
    x: float = Field(13.0, ge=0.5, le=80.0)
    y: float = Field(9.0, ge=0.5, le=80.0)
    decor: str = ""


class FixtureIn(BaseModel):
    type: str = "dancefloor"
    label: str = Field(..., min_length=1)
    x: float
    y: float
    w: float = Field(..., gt=0)
    h: float = Field(..., gt=0)


class SubmomentItem(BaseModel):
    id: str = ""
    title: str = Field(..., min_length=1)
    duration: int = Field(10, ge=1, le=360)
    owner: str = ""
    notes: str = ""


class TimelineIn(BaseModel):
    time: str = Field(..., min_length=1)
    duration: int = Field(30, ge=1, le=720)
    title: str = Field(..., min_length=1)
    category: str = "Recepción"
    itemType: Literal["moment", "break"] = "moment"
    owner: str = ""
    location: str = ""
    notes: str = ""
    submoments: list[SubmomentItem] = []


class TimelineBulkItem(TimelineIn):
    id: str = Field(..., min_length=1)


class TimelineBulkIn(BaseModel):
    items: list[TimelineBulkItem]


class ChecklistIn(BaseModel):
    phase: str = "3-5 meses"
    title: str = Field(..., min_length=1)
    owner: str = "Ambos"
    priority: Literal["alta", "media", "baja"] = "media"
    done: bool = False
    dueDate: str = ""
    notes: str = ""


class ExpenseIn(BaseModel):
    category: str = "Otros"
    vendor: str = Field(..., min_length=1)
    concept: str = Field(..., min_length=1)
    estimated: float = Field(0, ge=0)
    actual: float = Field(0, ge=0)
    perGuest: bool = True
    notes: str = ""


class PaymentIn(BaseModel):
    expenseId: str = Field(..., min_length=1)
    date: str = Field(..., min_length=1)
    amount: float = Field(..., gt=0)
    method: str = "Transferencia"
    status: Literal["pagado", "programado"] = "pagado"
    ref: str = ""
    notes: str = ""


class ImportPayload(BaseModel):
    settings: dict[str, Any]
    guests: list[dict[str, Any]] = []
    tables: list[dict[str, Any]] = []
    fixtures: list[dict[str, Any]] = []
    timeline: list[dict[str, Any]] = []
    checklist: list[dict[str, Any]] = []
    expenses: list[dict[str, Any]] = []
    payments: list[dict[str, Any]] = []
