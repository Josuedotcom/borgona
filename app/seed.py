ROOM_WIDTH = 26.0
ROOM_HEIGHT = 18.0

DEFAULT_SETTINGS = {
    "couple": "Josué & Sara",
    "date": "2027-03-20",
    "time": "16:00",
    "venue": "Finca de eventos Heliconias, Cereté, Córdoba",
    "currency": "COP",
    "estimatedGuests": 120,
    "budgetTotal": 0,
    "roomWidth": ROOM_WIDTH,
    "roomHeight": ROOM_HEIGHT,
    "notes": "Paleta: Olive Green (#423c23), Burgundy (#451414) y Cream (#cebea8).",
}

# Plantilla base de mesas para ~120 invitados (Mesa Novios + 12 mesas redondas de 10 = 122 sillas).
# Editable 100% desde el plano y sincronizada con la simulación 3D.
DEFAULT_TABLES = [
    {"id": "t_novios", "name": "Mesa Novios", "shape": "sweetheart", "capacity": 2, "x": 13.0, "y": 4.2, "decor": "Guirnalda verde oliva, rosas borgoña y velas cream"},
    {"id": "t1", "name": "Mesa 1", "shape": "round", "capacity": 10, "x": 4.2, "y": 5.5, "decor": "Mantel cream, camino oliva y velas borgoña"},
    {"id": "t2", "name": "Mesa 2", "shape": "round", "capacity": 10, "x": 8.2, "y": 6.2, "decor": "Mantel cream, camino oliva y velas borgoña"},
    {"id": "t3", "name": "Mesa 3", "shape": "round", "capacity": 10, "x": 17.8, "y": 6.2, "decor": "Mantel cream, camino oliva y velas borgoña"},
    {"id": "t4", "name": "Mesa 4", "shape": "round", "capacity": 10, "x": 21.8, "y": 5.5, "decor": "Mantel cream, camino oliva y velas borgoña"},
    {"id": "t5", "name": "Mesa 5", "shape": "round", "capacity": 10, "x": 3.8, "y": 9.8, "decor": "Mantel cream, follaje musgo y candelabros dorados"},
    {"id": "t6", "name": "Mesa 6", "shape": "round", "capacity": 10, "x": 7.8, "y": 10.6, "decor": "Mantel cream, follaje musgo y candelabros dorados"},
    {"id": "t7", "name": "Mesa 7", "shape": "round", "capacity": 10, "x": 18.2, "y": 10.6, "decor": "Mantel cream, follaje musgo y candelabros dorados"},
    {"id": "t8", "name": "Mesa 8", "shape": "round", "capacity": 10, "x": 22.2, "y": 9.8, "decor": "Mantel cream, follaje musgo y candelabros dorados"},
    {"id": "t9", "name": "Mesa 9", "shape": "round", "capacity": 10, "x": 4.8, "y": 14.5, "decor": "Mantel borgoña, servilletas cream y velas cónicas"},
    {"id": "t10", "name": "Mesa 10", "shape": "round", "capacity": 10, "x": 10.2, "y": 14.8, "decor": "Mantel borgoña, servilletas cream y velas cónicas"},
    {"id": "t11", "name": "Mesa 11", "shape": "round", "capacity": 10, "x": 15.8, "y": 14.8, "decor": "Mantel borgoña, servilletas cream y velas cónicas"},
    {"id": "t12", "name": "Mesa 12", "shape": "round", "capacity": 10, "x": 21.2, "y": 14.5, "decor": "Mantel borgoña, servilletas cream y velas cónicas"},
]

DEFAULT_FIXTURES = [
    {"id": "f_arch", "type": "arch", "label": "Arco Ceremonia", "x": 13.0, "y": 1.8, "w": 5.0, "h": 1.5},
    {"id": "f_dance", "type": "dancefloor", "label": "Pista de Baile", "x": 13.0, "y": 9.4, "w": 6.4, "h": 4.8},
    {"id": "f_dj", "type": "dj", "label": "DJ / Tarima", "x": 13.0, "y": 6.4, "w": 3.0, "h": 1.1},
    {"id": "f_bar", "type": "bar", "label": "Barra Cócteles", "x": 2.4, "y": 2.4, "w": 3.2, "h": 1.2},
    {"id": "f_buffet", "type": "buffet", "label": "Mesa de Dulces / Torta", "x": 23.6, "y": 2.4, "w": 3.2, "h": 1.2},
]

TIMELINE_TEMPLATE = [
    {"id": "tm_tpl_1", "time": "14:00", "duration": 90, "title": "Montaje floral, mesas y prueba de luces", "category": "Logística", "itemType": "moment", "owner": "Decoración / Planner", "location": "Finca Heliconias", "notes": "Revisar velas borgoña y follaje verde oliva.", "submoments": []},
    {"id": "tm_tpl_2", "time": "15:30", "duration": 30, "title": "Llegada de invitados y bienvenida", "category": "Recepción", "itemType": "moment", "owner": "Protocolo", "location": "Entrada principal", "notes": "Hidratación y guía de mesas.", "submoments": []},
    {
        "id": "tm_tpl_3",
        "time": "16:00",
        "duration": 45,
        "title": "Ceremonia",
        "category": "Ceremonia",
        "itemType": "moment",
        "owner": "Oficiante",
        "location": "Arco Ceremonia",
        "notes": "Ceremonia en el jardín.",
        "submoments": [
            {"id": "sm_1", "title": "Entrada del novio, madres y padrinos", "duration": 10, "owner": "Protocolo", "notes": ""},
            {"id": "sm_2", "title": "Entrada de Sara", "duration": 5, "owner": "Música", "notes": ""},
            {"id": "sm_3", "title": "Mensaje, votos y entrega de anillos", "duration": 20, "owner": "Oficiante", "notes": ""},
            {"id": "sm_4", "title": "Declaración y salida con pétalos", "duration": 10, "owner": "Todos", "notes": ""},
        ],
    },
    {"id": "tm_tpl_4", "time": "16:45", "duration": 60, "title": "Cóctel y sesión de fotos", "category": "Cóctel", "itemType": "moment", "owner": "Catering / Foto", "location": "Jardín / Barra", "notes": "Fotos familiares y con padrinos.", "submoments": []},
    {"id": "tm_tpl_break", "time": "17:45", "duration": 15, "title": "Descanso novios y acomodación de invitados", "category": "Descanso / Preparación", "itemType": "break", "owner": "Protocolo", "location": "Salón principal", "notes": "Retoque rápido antes de entrar a la cena.", "submoments": []},
    {"id": "tm_tpl_5", "time": "18:00", "duration": 90, "title": "Cena, palabras y brindis", "category": "Recepción", "itemType": "moment", "owner": "Catering", "location": "Salón principal", "notes": "Servicio para 120 invitados.", "submoments": []},
    {"id": "tm_tpl_6", "time": "19:30", "duration": 15, "title": "Primer baile Josué & Sara", "category": "Baile", "itemType": "moment", "owner": "DJ / Luces", "location": "Pista de Baile", "notes": "Iluminación cálida.", "submoments": []},
    {"id": "tm_tpl_7", "time": "19:45", "duration": 240, "title": "Fiesta, torta y hora loca", "category": "Baile", "itemType": "moment", "owner": "DJ / Música", "location": "Pista de Baile", "notes": "Abrir mesa de dulces y torta.", "submoments": []},
]

CHECKLIST_TEMPLATE = [
    {"id": "ck_tpl_1", "phase": "3-5 meses", "title": "Confirmar reserva y condiciones de Finca Heliconias", "owner": "Ambos", "priority": "alta", "done": False, "dueDate": "2027-01-10", "notes": "Verificar parqueadero, planta eléctrica y horarios."},
    {"id": "ck_tpl_2", "phase": "3-5 meses", "title": "Definir lista definitiva de 120 invitados", "owner": "Ambos", "priority": "alta", "done": False, "dueDate": "2027-01-15", "notes": "Separar familia y amigos con acompañantes."},
    {"id": "ck_tpl_3", "phase": "3-5 meses", "title": "Contratar catering y hacer degustación de menú", "owner": "Ambos", "priority": "alta", "done": False, "dueDate": "2027-01-25", "notes": "Confirmar opciones vegetarianas / alergias."},
    {"id": "ck_tpl_4", "phase": "3-5 meses", "title": "Aprobar propuesta floral Olive Green, Burgundy & Cream", "owner": "Sara", "priority": "media", "done": False, "dueDate": "2027-02-01", "notes": "Velas altas, musgo/eucalipto y mantelería."},
    {"id": "ck_tpl_5", "phase": "1 mes antes", "title": "Enviar invitaciones y activar confirmaciones RSVP", "owner": "Ambos", "priority": "alta", "done": False, "dueDate": "2027-02-15", "notes": "Fecha límite de confirmación: 10 días antes."},
    {"id": "ck_tpl_6", "phase": "1 mes antes", "title": "Cerrar distribución final de las 12 mesas en el plano", "owner": "Ambos", "priority": "alta", "done": False, "dueDate": "2027-03-05", "notes": "Imprimir seating chart y habladores."},
    {"id": "ck_tpl_7", "phase": "Semana final", "title": "Reunión técnica con DJ, fotografía y protocolo", "owner": "Josué", "priority": "media", "done": False, "dueDate": "2027-03-12", "notes": "Repasar cronograma minuto a minuto."},
    {"id": "ck_tpl_8", "phase": "Día anterior", "title": "Revisar saldos finales y kit de emergencia", "owner": "Ambos", "priority": "alta", "done": False, "dueDate": "2027-03-19", "notes": "Verificar comprobantes de pago."},
]
