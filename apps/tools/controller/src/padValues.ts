// The connected controllers' raw values, new every frame (livePads.ts), shared by inject rather
// than props: a component reading them re-renders every frame, and Vue sets every option's
// value attribute again on each render, which makes an open dropdown flicker in Firefox. So
// only <Live> parts (@web/ui/Live.vue) read them in their templates; everything else reads them in
// watchers.
import { inject, shallowRef, type InjectionKey, type ShallowRef } from 'vue';

export type PadValues = Map<number, number[]>;
export const PAD_VALUES: InjectionKey<ShallowRef<PadValues>> = Symbol('padValues');
export const usePadValues = () => inject(PAD_VALUES, () => shallowRef<PadValues>(new Map()), true);
