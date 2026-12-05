import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';
import type { WorkflowStateName } from '../models/workflow-definition.model.js';

/* Tipo documento hidratado de Mongoose para tipar resultados de consultas y guardados. */
export type WorkflowInstanceDocument =
  HydratedDocument<WorkflowInstanceSchemaEntity>;

/**
 * Representa el documento persistido en la colección `workflow_instances`.
 * Habilitamos `optimisticConcurrency` para que Mongoose controle versiones (`__v`)
 * y evite sobrescrituras accidentales ante peticiones concurrentes sobre la misma instancia.
 */
@Schema({
  collection: 'workflow_instances',
  timestamps: true, // Agrega automáticamente `createdAt` y `updatedAt`
  optimisticConcurrency: true,
})
export class WorkflowInstanceSchemaEntity {
  /*
   * Sobrescribimos `_id` como string porque el motor genera UUIDs (`randomUUID()`)
   * para identificar cada instancia de forma unívoca entre backend y frontend.
   */
  @Prop({ type: String, required: true })
  _id: string;

  @Prop({ type: String, required: true, trim: true, index: true })
  definitionId: string; // Identificador de la plantilla de flujo (ej. "approval-request")

  @Prop({ type: Number, required: true, default: 1 })
  definitionVersion: number; // Versión del flujo con la que se instanció el trámite

  /* Indicamos `type: String` explícitamente porque `WorkflowStateName` es un alias de tipo. */
  @Prop({ type: String, required: true, trim: true, index: true })
  currentState: WorkflowStateName; // Estado actual del flujo (ej. "DRAFT", "SUBMITTED")

  @Prop({ type: MongooseSchema.Types.Mixed, default: {} })
  context: Record<string, unknown>; // Contexto acumulado de datos del formulario dinámico

  createdAt?: Date; // Marca de tiempo de creación gestionada por Mongoose
  updatedAt?: Date; // Marca de tiempo de última actualización gestionada por Mongoose
}

export const WorkflowInstanceSchema = SchemaFactory.createForClass(
  WorkflowInstanceSchemaEntity,
);

/* Índice compuesto para acelerar búsquedas por definición y estado actual. */
WorkflowInstanceSchema.index({ definitionId: 1, currentState: 1 });
