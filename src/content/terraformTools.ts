import { s, type SchemaValidator } from '../core/schema.ts';
import {
  RESOURCE_IDS,
  TERRAFORM_TOOL_IDS,
  type ResourceCost,
  type TerraformToolId,
} from '../core/types.ts';

export interface TerraformToolDef {
  readonly id: TerraformToolId;
  readonly label: string;
  readonly shortLabel: string;
  readonly icon: string;
  readonly radius: number;
  readonly cost: ResourceCost;
  readonly modifiesWater: boolean;
  readonly elevationDelta: number;
  readonly description: string;
}

const COST_SCHEMA: SchemaValidator<ResourceCost> = s.record(
  s.oneOf(RESOURCE_IDS),
  s.int({ min: 1, max: 999 }),
);

export const TERRAFORM_TOOL_DEF_SCHEMA: SchemaValidator<TerraformToolDef> = s.object({
  id: s.oneOf(TERRAFORM_TOOL_IDS),
  label: s.string({ minLength: 1 }),
  shortLabel: s.string({ minLength: 1 }),
  icon: s.string({ minLength: 1 }),
  radius: s.number({ min: 0.5, max: 5.0 }),
  cost: COST_SCHEMA,
  modifiesWater: s.boolean(),
  elevationDelta: s.number({ min: -2.0, max: 2.0 }),
  description: s.string({ minLength: 1 }),
});

export const TERRAFORM_TOOL_DEFS: readonly TerraformToolDef[] = [
  {
    id: 'raise_hill',
    label: 'Raise Knoll',
    shortLabel: 'Raise',
    icon: '⛰️',
    radius: 2.2,
    cost: { stone: 2 },
    modifiesWater: false,
    elevationDelta: 0.4,
    description: 'Smoothly lifts a cozy Gaussian knoll (+0.4m) while protecting landmarks and preserving walkable transitions.',
  },
  {
    id: 'lower_basin',
    label: 'Carve Hollow',
    shortLabel: 'Lower',
    icon: '🏞️',
    radius: 2.2,
    cost: { stone: 2 },
    modifiesWater: false,
    elevationDelta: -0.4,
    description: 'Gently carves a sheltered meadow hollow (-0.4m) that gathers alluvial rainwater and fertility without breaching the sea.',
  },
  {
    id: 'soften_terrace',
    label: 'Smooth Terrace',
    shortLabel: 'Terrace',
    icon: '🪨',
    radius: 1.8,
    cost: { stone: 1 },
    modifiesWater: false,
    elevationDelta: 0,
    description: 'Averages steep cliff faces into buildable hillside terraces perfect for Cottages, Windmills, and Lantern Arches.',
  },
  {
    id: 'sculpt_water',
    label: 'Sculpt Pond & Stream',
    shortLabel: 'Pond',
    icon: '💧',
    radius: 1.6,
    cost: { stone: 3, embers: 4 },
    modifiesWater: true,
    elevationDelta: -0.35,
    description: 'Carves a freshwater pond or stream bend that hydrates nearby loam, freezes into winter ice bridges, and welcomes leaping trout.',
  },
  {
    id: 'plant_grove',
    label: 'Plant Living Grove',
    shortLabel: 'Grove',
    icon: '🍁',
    radius: 1.0,
    cost: { timber: 2 },
    modifiesWater: false,
    elevationDelta: 0,
    description: 'Sprouts swaying Pines, Crimson Maples, or Wildflower meadows to shelter winds, enrich fertility & welcome deer and foxes.',
  },
];
