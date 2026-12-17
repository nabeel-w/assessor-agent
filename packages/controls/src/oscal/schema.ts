import { z } from "zod";

/**
 * The parts of the OSCAL 1.1 catalog and profile models that ASD's ISM release uses and `aa`
 * reads. Unknown OSCAL fields are ignored, so a newer ISM release with extra metadata still loads.
 */

const OscalProp = z.object({ name: z.string(), ns: z.string().optional(), value: z.string() });
export type OscalProp = z.infer<typeof OscalProp>;

export const OscalPart = z.object({
  name: z.string(),
  prose: z.string().optional(),
  get parts(): z.ZodOptional<z.ZodArray<typeof OscalPart>> {
    return z.array(OscalPart).optional();
  },
});
export type OscalPart = z.infer<typeof OscalPart>;

const OscalControl = z.object({
  id: z.string(),
  props: z.array(OscalProp).default([]),
  parts: z.array(OscalPart).default([]),
});
export type OscalControl = z.infer<typeof OscalControl>;

export const OscalGroup = z.object({
  title: z.string().min(1),
  parts: z.array(OscalPart).default([]),
  controls: z.array(OscalControl).default([]),
  get groups(): z.ZodDefault<z.ZodArray<typeof OscalGroup>> {
    return z.array(OscalGroup).default([]);
  },
});
export type OscalGroup = z.infer<typeof OscalGroup>;

export const OscalCatalogDocument = z.object({
  catalog: z.object({
    metadata: z.object({ version: z.string() }),
    groups: z.array(OscalGroup).min(1),
  }),
});

const IncludeControls = z.object({ "with-ids": z.array(z.string()) });

export const OscalProfileDocument = z.object({
  profile: z.object({
    imports: z.array(z.object({ "include-controls": z.array(IncludeControls).min(1) })).min(1),
  }),
});
export type OscalProfile = z.infer<typeof OscalProfileDocument>["profile"];
