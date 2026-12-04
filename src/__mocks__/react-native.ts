export const View = 'View';
export const Text = 'Text';
export const TextInput = 'TextInput';
export const Pressable = 'Pressable';
export const Switch = 'Switch';
export const ScrollView = 'ScrollView';
export const FlatList = 'FlatList';
export const Modal = 'Modal';
export const SafeAreaView = 'SafeAreaView';
export const KeyboardAvoidingView = 'KeyboardAvoidingView';
export const ActivityIndicator = 'ActivityIndicator';

export const StatusBar = {
  currentHeight: 0,
};

export const Platform = {
  OS: 'web',
  select: <T,>(specifics: { web?: T; ios?: T; android?: T; default?: T }): T | undefined =>
    specifics.web ?? specifics.default,
};

export const useWindowDimensions = () => ({ width: 390, height: 844, scale: 1, fontScale: 1 });

export const StyleSheet = {
  hairlineWidth: 1,
  absoluteFill: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 },
  create: <T extends Record<string, unknown>>(styles: T): T => styles,
};
