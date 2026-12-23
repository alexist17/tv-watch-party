import { useRef, type ReactNode } from 'react';
import { KeyboardAvoidingView, ScrollView, StyleSheet, View, type ScrollViewInstance } from 'react-native';
import { Discussion, type DiscussionProps } from './Discussion';
import { TmdbAttribution } from './TmdbAttribution';

// Une page qui défile, avec sa discussion en bas (absente si discussion est null).
export function DiscussionScroll({ children, discussion }: { children: ReactNode; discussion: DiscussionProps | null }) {
  const scroll = useRef<ScrollViewInstance>(null);
  const discussionY = useRef(0);

  // Quand le clavier s'ouvre, on remonte la zone de texte pour qu'elle reste visible.
  function showComposer() {
    setTimeout(() => scroll.current?.scrollTo({ y: discussionY.current, animated: true }), 300);
  }

  return (
    <KeyboardAvoidingView behavior="padding" style={s.fill}>
      <ScrollView ref={scroll} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        {children}
        {discussion ? (
          <View onLayout={(event) => { discussionY.current = event.nativeEvent.layout.y; }}>
            <Discussion {...discussion} onComposerFocus={showComposer} />
          </View>
        ) : null}
        <TmdbAttribution />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 20, paddingTop: 4 },
});
