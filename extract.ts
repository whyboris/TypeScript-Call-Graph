import * as ts from "typescript";
const fs = require('fs');

const { green, red } = require('kleur');

const functionsToIgnore: string[] = []; // optionally ['require', 'parseInt', 'exec', 'reject', 'resolve'];

const allFunctions: string[] = [];
const calledFunctions: Map<string, string[]> = new Map();

let currentFunction = undefined; // to keep track of which function we are inside
let currentClass = undefined; // to keep track of which class we are inside

// =================================================================================================

/**
 * Recursively walk through TypeScript code extracting
 *  - function declarations and
 *  - function calls within each function
 *
 * Code modified from https://convincedcoder.com/2019/01/19/Processing-TypeScript-using-TypeScript/
 * @param node
 * @param sourceFile
 * @param indentLevel -- helpful for logging
 */
function extractFunctionCalls(node: ts.Node, sourceFile: ts.SourceFile, indentLevel: number) {

  // e.g `function hello()`
  if (ts.isFunctionDeclaration(node)) {
    node.forEachChild(child => {
      if (ts.isIdentifier(child)) {
        const declaredFunction: string = child.getText(sourceFile);
        updateDeclaredFunctions(declaredFunction);
      }
    });
  }

  // e.g. `this.hello()`
  if (ts.isMethodDeclaration(node)) {
    if (node.name && ts.isIdentifier(node.name)) {
      const methodName: string = node.name.getText(sourceFile);
      const declaredFunction: string = currentClass ? `${currentClass}.${methodName}` : methodName;
      if (!allFunctions.includes(declaredFunction)) { // This guard is necessary to prevent duplicates of class methods from appearing.
        updateDeclaredFunctions(declaredFunction);
      }
    }
  }

  // e.g. `constructor()`
  if (ts.isConstructorDeclaration(node)) {
    const declaredFunction = currentClass ? `${currentClass}.constructor` : 'constructor';
    if (!allFunctions.includes(declaredFunction)) {
      updateDeclaredFunctions(declaredFunction);
    }
  }

  // Arrow function
  if (
    ts.isVariableDeclaration(node) &&
    node.initializer &&
    ts.isArrowFunction(node.initializer) &&
    indentLevel === 3
  ) {
    const child = node.getChildAt(0, sourceFile);
    if (ts.isIdentifier(child)) {
      const declaredFunction: string = child.getText(sourceFile);
      updateDeclaredFunctions(declaredFunction);
    }
  }

  // First child must be `Identifier`
  // examples of what gets skipped: `fs.readFile('lol.json')` or `ipc.on('something', () => {})`
  if (ts.isCallExpression(node)) {
    const expression = node.expression;
    if (ts.isIdentifier(expression)) {
      const calledFunction: string = expression.getText(sourceFile);
      updateCalledFunctions(calledFunction);
    }
    
    // method call: ClassName.foo()
    if (ts.isPropertyAccessExpression(expression)) {
      const methodName = expression.name.getText(sourceFile);
      
      if (expression.expression.kind === ts.SyntaxKind.ThisKeyword && currentClass) {
        updateCalledFunctions(`${currentClass}.${methodName}`);
      } else if (ts.isIdentifier(expression.expression)) {
        const classOrObject = expression.expression.getText(sourceFile);
        updateCalledFunctions(`${classOrObject}.${methodName}`);
      }
    }
  }

  // e.g. `new ClassName()`
  if (ts.isNewExpression(node) && ts.isIdentifier(node.expression)) {
    updateCalledFunctions(node.expression.getText(sourceFile));
  }

  // e.g. `class ClassName`
  if (ts.isClassDeclaration(node) && node.name) {
    currentClass = node.name.getText(sourceFile);
  } 

  // logNode(node, sourceFile, indentLevel);

  node.forEachChild(child => extractFunctionCalls(child, sourceFile, indentLevel + 1));

  // Exit the current class
  if (ts.isClassDeclaration(node)) {
    currentClass = undefined;
  }
}

/**
 * Log stuff if needed
 * @param node
 * @param sourceFile
 * @param indentLevel
 */
function logNode(node: ts.Node, sourceFile: ts.SourceFile, indentLevel: number) {
  const indentation = "-".repeat(indentLevel);
  const syntaxKind = ts.SyntaxKind[node.kind];
  const nodeText = node.getText(sourceFile).split('\n')[0];
  console.log(`${indentation}${syntaxKind}: ${nodeText}`);
}

/**
 * Update `allFunctions` and `currentFunction`
 * @param declaredFunction
 */
function updateDeclaredFunctions(declaredFunction: string): void {
  currentFunction = declaredFunction;
  allFunctions.push(declaredFunction);
}

/**
 * Update `calledFunctions` map with current called function name
 * @param calledFunction - name of the function getting called
 */
function updateCalledFunctions(calledFunction: string): void {
  if (!functionsToIgnore.includes(calledFunction)) {

    if (calledFunctions.has(currentFunction)) {
      const pastCalls = calledFunctions.get(currentFunction);
      pastCalls.push(calledFunction);
      calledFunctions.set(currentFunction, pastCalls);
    } else {
      calledFunctions.set(currentFunction, [calledFunction]);
    }
  }
}

export function processFiles(filenames: string[]) {

  // =================================================================================================
  // instead of: extractFunctionCalls(sourceFile, 0, sourceFile);
  // grab all the root nodes first
  // then do recursion for each
  filenames.forEach((filename) => {

    const rootNodes: ts.Node[] = [];

    let codeAsString: string;

    let skipFile: boolean = false;

    try {
      codeAsString = fs.readFileSync(filename).toString();
    } catch (err) {
      console.log('File', green(filename), red('not found!'), ' - skipping');
      skipFile = true;
    }

    if (!skipFile) {
      const sourceFile: ts.SourceFile = ts.createSourceFile(filename, codeAsString, ts.ScriptTarget.Latest);

      sourceFile.forEachChild((child: ts.Node) => {
        rootNodes.push(child)
      });

      rootNodes.forEach((node: ts.Node) => {
        currentFunction = undefined;
        extractFunctionCalls(node, sourceFile, 1);
      });
    }

  });

  calledFunctions.delete(undefined);

  // Output
  console.log('');
  console.log('======================================');
  console.log(allFunctions);
  console.log('--------------------------------------');
  console.log(calledFunctions);
  console.log('--------------------------------------');
  console.log('Functions: \t\t\t', allFunctions.length);
  console.log('Functions that call others: \t', calledFunctions.size);
  console.log('--------------------------------------');

  // Only include functions that exist in the `allFunctions` list
  calledFunctions.forEach((value, key) => {
    calledFunctions.set(key, value.filter((calledFunc: string) => {
      return allFunctions.includes(calledFunc);
    }));
    if (!calledFunctions.get(key).length) {
      calledFunctions.delete(key);
    }
  });

  // console.log(calledFunctions);

  const functions = {
    all: allFunctions,
    called: calledFunctions,
  }

  return functions;
}
