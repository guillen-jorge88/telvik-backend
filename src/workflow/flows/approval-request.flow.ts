import { WorkflowDefinition } from '../models/workflow-definition.model.js';

// Exportamos una constante tipada como WorkflowDefinition.
// Si olvidamos una propiedad obligatoria o escribimos mal un tipo, TypeScript marca error aquí mismo.
export const APPROVAL_REQUEST_FLOW: WorkflowDefinition = {
  id: 'approval-request',
  name: 'Solicitud de Aprobación',
  version: 1,
  initialState: 'DRAFT', // Todo trámite nuevo arranca en borrador
  finalStates: ['APPROVED', 'REJECTED'], // Una vez aprobada o rechazada, la solicitud no debería seguir moviéndose.
  states: ['DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED'],

  // Lista de reglas: de qué estado salimos, con qué evento y a qué estado llegamos.
  transitions: [
    {
      from: 'DRAFT',
      event: 'SUBMIT',
      to: 'SUBMITTED',
      requiredFields: ['title', 'amount'], // No puede enviarse sin título ni monto
      // Guarda: verifica que el monto convertido a número sea mayor que 0.
      guard: (_context, payload) => Number(payload.amount) > 0,
    },
    {
      from: 'SUBMITTED',
      event: 'APPROVE',
      to: 'APPROVED',
      requiredFields: ['reviewer'], // Exige quién aprueba
    },
    {
      from: 'SUBMITTED',
      event: 'REJECT',
      to: 'REJECTED',
      requiredFields: ['reviewer', 'reason'], // Al rechazar, exige revisor y motivo
    },
  ],

  // Esquema de campos por estado: le dice al cliente qué pedir en cada etapa.
  stepSchemas: {
    DRAFT: [
      {
        name: 'title',
        label: 'Título de la solicitud',
        type: 'text',
        required: true,
      },
      {
        name: 'amount',
        label: 'Monto',
        type: 'number',
        required: true,
      },
    ],
    SUBMITTED: [
      {
        name: 'reviewer',
        label: 'Revisor',
        type: 'text',
        required: true,
      },
      {
        name: 'reason',
        label: 'Motivo de rechazo',
        type: 'text',
        required: false,
      },
    ],
  },
};