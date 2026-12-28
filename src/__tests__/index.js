import React from 'react'
import { render, cleanup, fireEvent } from 'react-testing-library'
import { Provider, Preview, Editor, usePreview, useEditor, createRenderer } from '../index.js'
import 'jest-dom/extend-expect'

afterEach(cleanup)

test('it renders', () => {
  expect(() =>
    render(
      <Provider code={'const a = "a"'}>
        <Editor />
        <Preview />
      </Provider>,
    ),
  ).not.toThrow()
})

test('usePreview renders the output code to the provided element', () => {
  function CustomPreview() {
    usePreview({ render: createRenderer(`[data-testid="here"]`) })
    return <div data-testid="here" />
  }
  const { getByTestId } = render(
    <Provider
      code={`function Test(){ return 'Test'; };
render(React.createElement(Test));`}
    >
      <CustomPreview />
    </Provider>,
  )

  expect(getByTestId('here').textContent).toBe('Test')
})

test('useEditor gives me the appropriate props', () => {
  const code = 'const a = "a"'
  let props
  function CustomEditor() {
    props = useEditor({ getHighlighterProps: p => p })
    return null
  }
  render(
    <Provider code={code}>
      <CustomEditor />
    </Provider>,
  )

  expect(props.onValueChange).toBeDefined()
  expect(props.highlight).toBeDefined()
  expect(props.value).toEqual(code)
})

describe('Preview error recovery', () => {
  const broken = "render(React.createElement(function Broken() { throw new Error('broken') }))"
  const fixed = "render(React.createElement('strong', null, 'fixed'))"

  beforeEach(() => {
    // jsdom reports caught exceptions from React's development build.
    const log = console.error
    jest.spyOn(console, 'error').mockImplementation((message, ...args) => {
      if (!String(message).startsWith('Error: Uncaught [')) log(message, ...args)
    })
  })

  afterEach(() => console.error.mockRestore())

  function setup(code, props = {}) {
    const { container, getByTestId } = render(
      <Provider code={code} {...props}>
        <Editor />
        <Preview data-testid="preview" />
      </Provider>,
    )
    const editor = container.querySelector('textarea')
    return {
      preview: getByTestId('preview'),
      edit: value => fireEvent.change(editor, { target: { value } }),
    }
  }

  test('shows the error by default and recovers when the editor changes', () => {
    const { preview, edit } = setup(broken)
    expect(preview.textContent).toContain('broken')
    edit(fixed)
    expect(preview.textContent).toBe('fixed')
  })

  test('passes each render error to the fallback and replaces it on success', () => {
    const first = new Error('first')
    const second = new Error('second')
    const renderFallback = jest.fn(error => <em>{error.message}</em>)
    const { preview, edit } = setup(fixed, {
      scope: { first, second },
      renderFallback,
    })
    expect(renderFallback).not.toHaveBeenCalled()
    edit('render(React.createElement(() => { throw first }))')
    expect(renderFallback).toHaveBeenCalledWith(first)
    expect(preview.querySelector('em').textContent).toBe('first')
    edit('render(React.createElement(() => { throw second }))')
    expect(renderFallback).toHaveBeenCalledWith(second)
    expect(preview.querySelector('em').textContent).toBe('second')
    edit(fixed)
    expect(preview.textContent).toBe('fixed')
  })

  test('recovers from transform, syntax and evaluation errors', () => {
    const { preview, edit } = setup('invalid JSX', {
      transformCode(code) {
        if (code === 'invalid JSX') throw new Error('transform failed')
        return code
      },
      renderFallback: error => (error instanceof SyntaxError ? 'syntax failed' : error.message),
    })
    expect(preview.textContent).toBe('transform failed')
    edit('const =')
    expect(preview.textContent).toBe('syntax failed')
    edit("throw new Error('evaluation failed')")
    expect(preview.textContent).toBe('evaluation failed')
    edit(fixed)
    expect(preview.textContent).toBe('fixed')
  })

  test('retries when the provider supplies new code or scope', () => {
    const code = 'render(React.createElement(App))'
    function BrokenApp() {
      throw new Error('bad scope')
    }
    const view = (source, scope) => (
      <Provider code={source} scope={scope}>
        <Preview data-testid="preview" />
      </Provider>
    )
    const { getByTestId, rerender } = render(view(code, { App: BrokenApp }))
    const preview = getByTestId('preview')
    expect(preview.textContent).toContain('bad scope')
    rerender(view(code, { App: () => 'new scope' }))
    expect(preview.textContent).toBe('new scope')
    rerender(view(broken))
    expect(preview.textContent).toContain('broken')
    rerender(view(fixed))
    expect(preview.textContent).toBe('fixed')
  })

  test('keeps live component state when an inline renderFallback changes', () => {
    const code = `
      function Counter() {
        const [count, setCount] = useState(0)
        return React.createElement('button', { onClick: () => setCount(count + 1) }, count)
      }
      render(React.createElement(Counter))
    `
    const transformCode = jest.fn(source => source)
    const view = () => (
      <Provider code={code} transformCode={transformCode} renderFallback={error => error.message}>
        <Preview />
      </Provider>
    )
    const { container, rerender } = render(view())
    const button = container.querySelector('button')
    fireEvent.click(button)
    fireEvent.click(button)
    expect(button.textContent).toBe('2')
    rerender(view())
    expect(container.querySelector('button').textContent).toBe('2')
    expect(transformCode).toHaveBeenCalledTimes(1)
  })

  test('updates an inline renderFallback without retrying a failed preview', () => {
    const Broken = jest.fn(() => {
      throw new Error('broken')
    })
    const scope = { Broken }
    const transformCode = jest.fn(source => source)
    const view = label => (
      <Provider
        code="render(React.createElement(Broken))"
        scope={scope}
        transformCode={transformCode}
        renderFallback={error => <em>{label} {error.message}</em>}
      >
        <Preview />
      </Provider>
    )
    const { container, rerender } = render(view('before'))
    expect(container.textContent).toBe('before broken')
    Broken.mockClear()
    rerender(view('after'))
    expect(container.textContent).toBe('after broken')
    expect(transformCode).toHaveBeenCalledTimes(1)
    expect(Broken).not.toHaveBeenCalled()
  })

  test('keeps edits and preview props across unrelated parent renders', () => {
    const transformCode = jest.fn(code => code)
    const view = className => (
      <Provider code={fixed} transformCode={transformCode}>
        <Editor />
        <Preview className={className} />
      </Provider>
    )
    const { container, rerender } = render(view('before'))
    const editor = container.querySelector('textarea')
    fireEvent.change(editor, { target: { value: broken } })
    rerender(view('after'))
    const preview = container.querySelector('[data-react-preview-editor="preview"]')
    expect(preview.className).toBe('after')
    expect(editor.value).toBe(broken)
    expect(preview.textContent).toContain('broken')
    expect(transformCode).toHaveBeenCalledTimes(2)
  })
})
