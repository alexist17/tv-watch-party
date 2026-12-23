import { useRef, type ReactNode } from 'react';
import { KeyboardAvoidingView, ScrollView, StyleSheet, type ScrollViewInstance, type ViewInstance } from 'react-native';
import { Discussion, type DiscussionProps } from './Discussion';
import { TmdbAttribution } from './TmdbAttribution';

// Une page qui défile, avec sa discussion en bas (absente si discussion est null).
export function DiscussionScroll({ children, discussion }: { children: ReactNode; discussion: DiscussionProps | null }) {
  const scroll = useRef<ScrollViewInstance>(null);
  const offset = useRef(0); // position actuelle dans la page

  // Quand le clavier s'ouvre, on remonte la zone de texte pour qu'elle reste visible.
  function showComposer(view: ViewInstance | null) {
    setTimeout(() => {
      view?.measureInWindow((_x, y) => {
        scroll.current?.scrollTo({ y: Math.max(0, offset.current + y - 140), animated: true });
      });
    }, 300);
  }

  return (
    <KeyboardAvoidingView behavior="padding" style={s.fill}>
      <ScrollView ref={scroll} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled"
        scrollEventThrottle={16} onScroll={(event) => { offset.current = event.nativeEvent.contentOffset.y; }}>
        {children}
        {discussion ? <Discussion {...discussion} onComposerFocus={showComposer} /> : null}
        <TmdbAttribution />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 20, paddingTop: 4 },
});
