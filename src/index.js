import React, {
  useEffect,
  useContext,
  useState,
  useRef,
  useReducer,
  useMemo,
  useCallback,
} from 'react'
import ReactDOM from 'react-dom'
import Highlight, { defaultProps } from 'prism-react-renderer'
import CodeEditor from 'react-simple-code-editor'

export function createRenderer(mountSelector = `[data-react-preview-editor="preview"]`) {
  return function render(element) {
    ReactDOM.render(element, document.querySelector(mountSelector))
  }
}

const defaultScope = {
  React,
  Fragment: React.Fragment,
  Component: React.Component,
  render: createRenderer(),
  useEffect,
  useContext,
  useState,
  useRef,
  useReducer,
  useMemo,
  useCallback,
}

const codeContext = React.createContext({
  code: '',
  scope: defaultScope,
  renderFallback: null,
  transformCode(code) {
    return code
  },
  dispatch(action) {},
})

const TYPES = {
  ERROR: 'error',
  EDIT: 'edit',
  RESET: 'reset',
}

const initialState = { initialCode: '', code: '', error: null }

function reducer(state = initialState, { type, payload }) {
  switch (type) {
    case TYPES.ERROR:
      return {
        ...state,
        error: payload,
      }
    case TYPES.EDIT:
      return {
        ...state,
        code: payload,
      }
    case TYPES.RESET:
      return { ...initialState, initialCode: payload, code: payload }
    default: {
      return state
    }
  }
}

export function Provider({ code, transformCode, scope, renderFallback, children }) {
  const [state, dispatch] = useReducer(reducer, {
    code,
    initialCode: code,
    error: null,
  })

  // Keep local edits until the caller supplies different source code.
  if (code !== state.initialCode) {
    dispatch({ type: TYPES.RESET, payload: code })
  }

  const mergedScope = useMemo(() => ({ ...defaultScope, ...scope }), [scope])
  const ctx = useMemo(
    () => ({
      ...state,
      scope: mergedScope,
      dispatch,
      transformCode,
      renderFallback,
    }),
    [state, mergedScope, transformCode, renderFallback],
  )
  return <codeContext.Provider value={ctx}>{children}</codeContext.Provider>
}

Provider.defaultProps = {
  transformCode(code) {
    return code
  },
  scope: defaultScope,
}

export function usePreview({
  render = createRenderer(`[data-react-preview-editor="preview"]`),
  scope: hookScope = {},
} = {}) {
  const { code, scope, transformCode } = useContext(codeContext)
  const resolvedScope = { ...scope, ...hookScope, render }
  useEffect(() => {
    let transformed = transformCode(code)
    const func = new Function(...Object.keys(resolvedScope), transformed)
    func(...Object.values(resolvedScope))
  }, [code, scope, transformCode])
}

class PreviewErrorBoundary extends React.Component {
  constructor(props) {
    super(props)
    this.state = { resetKey: props.resetKey, hasError: false }
  }

  static getDerivedStateFromProps({ resetKey }, state) {
    if (resetKey !== state.resetKey) {
      return { resetKey, hasError: false, error: null }
    }
    return null
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error }
  }

  render() {
    const { children, renderFallback } = this.props
    const { hasError, error } = this.state
    if (hasError) {
      return renderFallback ? renderFallback(error) : <pre>{String(error)}</pre>
    }
    return children
  }
}

function PreviewContent({ children }) {
  const [output, setOutput] = useState(null)
  // Keep evaluated elements inside the boundary instead of mounting a separate React root.
  usePreview({ render: (element = null) => setOutput({ element }) })
  return output ? output.element : children
}

export function Preview({ children = null, ...props }) {
  const { code, scope, transformCode, renderFallback } = useContext(codeContext)
  // Retry only when the inputs to usePreview's evaluation effect change.
  const resetKey = useMemo(() => ({ code, scope, transformCode }), [code, scope, transformCode])
  return (
    <div {...props} data-react-preview-editor="preview">
      <PreviewErrorBoundary resetKey={resetKey} renderFallback={renderFallback}>
        <PreviewContent>{children}</PreviewContent>
      </PreviewErrorBoundary>
    </div>
  )
}

export function useEditor({ getHighlighterProps }) {
  const { code, dispatch } = useContext(codeContext)

  return {
    value: code,
    onValueChange: code => dispatch({ type: TYPES.EDIT, payload: code }),
    highlight: code => (
      <Highlight
        {...getHighlighterProps({
          ...defaultProps,
          code,
          language: 'jsx',
        })}
      >
        {({ className, style, tokens, getLineProps, getTokenProps }) => (
          <React.Fragment>
            {tokens.map((line, i) => (
              <div {...getLineProps({ line, key: i })}>
                {line.map((token, key) => (
                  <span {...getTokenProps({ token, key })} />
                ))}
              </div>
            ))}
          </React.Fragment>
        )}
      </Highlight>
    ),
  }
}

export function Editor({ getHighlighterProps, ...props }) {
  const editorProps = useEditor({ getHighlighterProps })

  return <CodeEditor {...editorProps} {...props} />
}

Editor.defaultProps = {
  getHighlighterProps(props) {
    return props
  },
}
