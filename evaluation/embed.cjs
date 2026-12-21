// Literal fragment URLs inherit the host file's base URL in an iframe.
// Resolve them against the embedded document, preserving its own history.
function embeddedDocument(html){
 return html.replace(/(\bhistory\.(?:pushState|replaceState)\([^;\n]*?,\s*['"]['"]\s*,\s*['"])#/g,'$1about:srcdoc#')
}
if(typeof module!=='undefined')module.exports=embeddedDocument
